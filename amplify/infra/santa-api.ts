import { CfnOutput, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { Alarm, ComparisonOperator, TreatMissingData } from 'aws-cdk-lib/aws-cloudwatch';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import type { IUserPool, IUserPoolClient } from 'aws-cdk-lib/aws-cognito';
import * as ddb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat, type NodejsFunctionProps } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';
import { fileURLToPath } from 'node:url';
import { ROUTES, type Target } from '../functions/shared/route-table';
import { DEFAULT_THROTTLE, type Stage } from './config';

export interface SantaApiProps {
  userPool: IUserPool;
  userPoolClient: IUserPoolClient;
  stage: Stage;
  /** Origins the browser may call from. Default: any (calls carry a bearer token, no cookies). Set this in production. */
  allowedOrigins?: string[];
  /** Public URL of the web app, used in invite links. */
  appBaseUrl?: string;
}

const here = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));

const DDB_RW_ACTIONS = ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:BatchWriteItem', 'dynamodb:ConditionCheckItem'];

/**
 * The backend that sits outside Amplify's generated data API: one table, one KMS key, two Lambdas and an HTTP API.
 * It is a plain Construct so it can live in an Amplify stack (backend.ts) or in a test stack.
 */
export class SantaApi extends Construct {
  readonly table: ddb.Table;
  readonly key: kms.Key;
  readonly httpApi: apigw.HttpApi;
  readonly apiFunction: NodejsFunction;
  readonly drawRepairFunction: NodejsFunction;

  constructor(scope: Construct, id: string, props: SantaApiProps) {
    super(scope, id);
    const prod = props.stage === 'prod';
    const removal = prod ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY;
    const stack = Stack.of(this);

    // ---- DynamoDB: one table, on-demand, point-in-time recovery, deletion protection in prod (D-4, SDD 4.1) ----
    this.table = new ddb.Table(this, 'SantaTable', {
      partitionKey: { name: 'PK', type: ddb.AttributeType.STRING },
      sortKey: { name: 'SK', type: ddb.AttributeType.STRING },
      billingMode: ddb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: prod,
      removalPolicy: removal,
      // Expires rate-limit counters, invite codes and proof images. No other item has a `ttl` attribute.
      timeToLiveAttribute: 'ttl',
    });
    this.table.addGlobalSecondaryIndex({
      indexName: 'GSI1',
      partitionKey: { name: 'GSI1PK', type: ddb.AttributeType.STRING },
      sortKey: { name: 'GSI1SK', type: ddb.AttributeType.STRING },
      // Not ALL: the index must not copy the encrypted address.
      projectionType: ddb.ProjectionType.INCLUDE,
      nonKeyAttributes: ['status', 'role'],
    });

    // ---- Log groups (30 days) ----
    const retention = logs.RetentionDays.ONE_MONTH; // 30 days, see LOG_RETENTION_DAYS
    const apiLogs = new logs.LogGroup(this, 'ApiLogs', { retention, removalPolicy: RemovalPolicy.DESTROY });
    const drawLogs = new logs.LogGroup(this, 'DrawRepairLogs', { retention, removalPolicy: RemovalPolicy.DESTROY });
    const accessLogs = new logs.LogGroup(this, 'HttpAccessLogs', { retention, removalPolicy: RemovalPolicy.DESTROY });

    // ---- One role per Lambda, nothing but what the code uses ----
    const apiRole = this.lambdaRole('ApiRole', apiLogs, DDB_RW_ACTIONS);
    const drawRole = this.lambdaRole('DrawRepairRole', drawLogs, [...DDB_RW_ACTIONS]);

    // ---- KMS: one customer-managed key, rotation on, used only by the two Lambda roles (D-5, SDD 4.4) ----
    this.key = new kms.Key(this, 'SantaKey', {
      description: 'Encrypts matches and postal addresses for Secret Santa, Sorted',
      enableKeyRotation: true,
      removalPolicy: removal,
      pendingWindow: Duration.days(prod ? 30 : 7),
      // Own policy instead of the CDK default, which would let any IAM admin use the key for encryption and decryption.
      policy: new iam.PolicyDocument({
        statements: [
          new iam.PolicyStatement({
            sid: 'AccountMayManageButNotUseTheKey',
            principals: [new iam.AccountRootPrincipal()],
            actions: [
              'kms:CreateAlias', 'kms:Describe*', 'kms:Enable*', 'kms:Get*', 'kms:List*', 'kms:Put*', 'kms:Update*',
              'kms:Revoke*', 'kms:Disable*', 'kms:Delete*', 'kms:ScheduleKeyDeletion', 'kms:CancelKeyDeletion',
              'kms:TagResource', 'kms:UntagResource',
            ],
            resources: ['*'],
          }),
          ...[apiRole, drawRole].map(
            (role, i) =>
              new iam.PolicyStatement({
                sid: `LambdaUse${i === 0 ? 'Api' : 'DrawRepair'}`,
                principals: [new iam.ArnPrincipal(role.roleArn)],
                actions: ['kms:Encrypt', 'kms:Decrypt'],
                resources: ['*'],
                // Calls must carry an encryption context, and only the keys groupId and userId.
                conditions: {
                  Null: { 'kms:EncryptionContextKeys': 'false' },
                  'ForAllValues:StringEquals': { 'kms:EncryptionContextKeys': ['groupId', 'userId'] },
                },
              }),
          ),
        ],
      }),
    });

    const common: NodejsFunctionProps = {
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: here('../../'),
      depsLockFilePath: here('../../package-lock.json'),
      bundling: {
        format: OutputFormat.CJS,
        target: 'node22',
        minify: true,
        sourceMap: true,
        // The Node 22 runtime ships AWS SDK v3; bundling it again would only add size.
        externalModules: ['@aws-sdk/*'],
      },
      environment: {
        TABLE_NAME: this.table.tableName,
        KMS_KEY_ARN: this.key.keyArn,
        NODE_OPTIONS: '--enable-source-maps',
        ...(props.appBaseUrl ? { APP_BASE_URL: props.appBaseUrl } : {}),
      },
    };

    this.apiFunction = new NodejsFunction(this, 'ApiFunction', {
      ...common,
      entry: here('../functions/api/handler.ts'),
      handler: 'handler',
      role: apiRole,
      logGroup: apiLogs,
      memorySize: 256,
      timeout: Duration.seconds(10),
      description: 'Secret Santa API: all routes except the draw and the repair',
    });
    this.drawRepairFunction = new NodejsFunction(this, 'DrawRepairFunction', {
      ...common,
      entry: here('../functions/draw-repair/handler.ts'),
      handler: 'handler',
      role: drawRole,
      logGroup: drawLogs,
      memorySize: 512,
      timeout: Duration.seconds(30),
      description: 'Secret Santa draw, dropout repair and withdrawal after the draw',
    });

    // ---- HTTP API with a JWT authorizer on the Cognito user pool ----
    this.httpApi = new apigw.HttpApi(this, 'HttpApi', {
      description: 'Secret Santa, Sorted API',
      createDefaultStage: false,
      corsPreflight: {
        allowOrigins: props.allowedOrigins ?? ['*'],
        allowMethods: [apigw.CorsHttpMethod.GET, apigw.CorsHttpMethod.POST, apigw.CorsHttpMethod.PUT, apigw.CorsHttpMethod.PATCH, apigw.CorsHttpMethod.DELETE, apigw.CorsHttpMethod.OPTIONS],
        allowHeaders: ['authorization', 'content-type'],
        maxAge: Duration.hours(1),
      },
    });
    // Tokens are the ID token: its `aud` is the app client id.
    const authorizer = new HttpJwtAuthorizer('CognitoJwt', `https://cognito-idp.${stack.region}.amazonaws.com/${props.userPool.userPoolId}`, {
      jwtAudience: [props.userPoolClient.userPoolClientId],
      identitySource: ['$request.header.Authorization'],
    });
    const integrations: Record<Target, HttpLambdaIntegration> = {
      api: new HttpLambdaIntegration('ApiIntegration', this.apiFunction),
      'draw-repair': new HttpLambdaIntegration('DrawRepairIntegration', this.drawRepairFunction),
    };
    const routeSettings: Record<string, { ThrottlingRateLimit: number; ThrottlingBurstLimit: number }> = {};
    for (const r of ROUTES) {
      this.httpApi.addRoutes({
        path: r.path,
        methods: [r.method as apigw.HttpMethod],
        integration: integrations[r.target],
        authorizer: r.auth ? authorizer : new apigw.HttpNoneAuthorizer(),
      });
      if (r.throttle) routeSettings[`${r.method} ${r.path}`] = { ThrottlingRateLimit: r.throttle.rate, ThrottlingBurstLimit: r.throttle.burst };
    }

    const stage = new apigw.HttpStage(this, 'DefaultStage', {
      httpApi: this.httpApi,
      autoDeploy: true,
      throttle: { rateLimit: DEFAULT_THROTTLE.rate, burstLimit: DEFAULT_THROTTLE.burst },
    });
    const cfnStage = stage.node.defaultChild as apigw.CfnStage;
    cfnStage.routeSettings = routeSettings;
    // No IP address, no user id, no query string in access logs.
    cfnStage.accessLogSettings = {
      destinationArn: accessLogs.logGroupArn,
      format: JSON.stringify({
        requestId: '$context.requestId', routeKey: '$context.routeKey', status: '$context.status',
        latencyMs: '$context.responseLatency', integrationError: '$context.integrationErrorMessage',
      }),
    };
    accessLogs.addToResourcePolicy(
      new iam.PolicyStatement({
        principals: [new iam.ServicePrincipal('apigateway.amazonaws.com')],
        actions: ['logs:CreateLogStream', 'logs:PutLogEvents'],
        resources: [accessLogs.logGroupArn],
        conditions: { StringEquals: { 'aws:SourceAccount': stack.account } },
      }),
    );

    // ---- Alarms on errors, no sensitive data in them (NFR-10) ----
    for (const [name, fn] of [['Api', this.apiFunction], ['DrawRepair', this.drawRepairFunction]] as const) {
      new Alarm(this, `${name}Errors`, {
        metric: fn.metricErrors({ period: Duration.minutes(5) }),
        threshold: 1,
        evaluationPeriods: 1,
        comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: TreatMissingData.NOT_BREACHING,
        alarmDescription: `${name} Lambda reported errors`,
      });
    }

    // ---- Outputs for the front end ----
    new CfnOutput(this, 'ApiUrl', { value: this.httpApi.apiEndpoint, description: 'Base URL of the HTTP API. Routes start with /v1' });
    new CfnOutput(this, 'UserPoolId', { value: props.userPool.userPoolId });
    new CfnOutput(this, 'UserPoolClientId', { value: props.userPoolClient.userPoolClientId });
    new CfnOutput(this, 'TableName', { value: this.table.tableName });
  }

  get apiUrl(): string {
    return this.httpApi.apiEndpoint;
  }

  /** Execution role: write to its own log group, and use DynamoDB on this table and GSI1 only. */
  private lambdaRole(id: string, logGroup: logs.LogGroup, actions: string[]): iam.Role {
    const role = new iam.Role(this, id, { assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com') });
    logGroup.grantWrite(role);
    role.addToPolicy(
      new iam.PolicyStatement({
        actions,
        resources: [this.table.tableArn, `${this.table.tableArn}/index/GSI1`],
      }),
    );
    return role;
  }
}
