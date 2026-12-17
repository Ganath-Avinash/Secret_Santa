import { CfnOutput, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { Alarm, ComparisonOperator, TreatMissingData } from 'aws-cdk-lib/aws-cloudwatch';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import type { IUserPool, IUserPoolClient } from 'aws-cdk-lib/aws-cognito';
import * as ddb from 'aws-cdk-lib/aws-dynamodb';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat, type NodejsFunctionProps } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as scheduler from 'aws-cdk-lib/aws-scheduler';
import * as sqs from 'aws-cdk-lib/aws-sqs';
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
  /**
   * Sender address for email (SES_FROM_ADDRESS at synth time). It must be a verified SES identity in `sesRegion`.
   * Unset: no SES permission is granted and the jobs Lambda only logs what it would have sent.
   */
  sesFromAddress?: string;
  /** SES region (SES_REGION). Default: the stack's region. */
  sesRegion?: string;
  /** Gift ideas (FR-11.3). Both must be set for the api Lambda to get the flag and the Bedrock permission. */
  ideasEnabled?: boolean;
  bedrockModelId?: string;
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
  readonly jobsFunction: NodejsFunction;
  readonly scheduleGroup: scheduler.CfnScheduleGroup;
  readonly schedulerDlq: sqs.Queue;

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
    const jobsLogs = new logs.LogGroup(this, 'JobsLogs', { retention, removalPolicy: RemovalPolicy.DESTROY });
    const accessLogs = new logs.LogGroup(this, 'HttpAccessLogs', { retention, removalPolicy: RemovalPolicy.DESTROY });

    // ---- One role per Lambda, nothing but what the code uses ----
    const apiRole = this.lambdaRole('ApiRole', apiLogs, DDB_RW_ACTIONS);
    const drawRole = this.lambdaRole('DrawRepairRole', drawLogs, [...DDB_RW_ACTIONS]);
    const jobsRole = this.lambdaRole('JobsRole', jobsLogs, [...DDB_RW_ACTIONS]);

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
          ...[apiRole, drawRole, jobsRole].map(
            (role, i) =>
              new iam.PolicyStatement({
                sid: `LambdaUse${['Api', 'DrawRepair', 'Jobs'][i]}`,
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

    // ---- Release 3: the jobs Lambda, EventBridge Scheduler, a daily rule, SES and Bedrock permissions ----
    const sesRegion = props.sesRegion ?? stack.region;
    this.jobsFunction = new NodejsFunction(this, 'JobsFunction', {
      ...common,
      entry: here('../functions/jobs/handler.ts'),
      handler: 'handler',
      role: jobsRole,
      logGroup: jobsLogs,
      memorySize: 512,
      // Email goes out at one a second, so a batch of 30 takes about half a minute. Scheduler and the daily rule call it asynchronously.
      timeout: Duration.minutes(5),
      description: 'Secret Santa jobs: scheduled draw, reminders, email, daily clean-up',
      environment: {
        ...common.environment,
        SES_REGION: sesRegion,
        ...(props.sesFromAddress ? { SES_FROM_ADDRESS: props.sesFromAddress } : {}),
      },
    });
    if (props.sesFromAddress) {
      // Only the jobs Lambda may send, and only from the configured address. The address (or its domain) must be a verified
      // identity in SES, in `sesRegion`. In the SES sandbox the recipient must be verified too; ask AWS for production access
      // before inviting strangers. Verification is done in the SES console or with `aws sesv2 create-email-identity`, not by this stack.
      jobsRole.addToPolicy(
        new iam.PolicyStatement({
          actions: ['ses:SendEmail'],
          resources: [`arn:${stack.partition}:ses:${sesRegion}:${stack.account}:identity/*`],
          conditions: { StringEquals: { 'ses:FromAddress': props.sesFromAddress } },
        }),
      );
    }

    // Schedules for the draw and the reminders live in their own group, so permissions can name it.
    this.scheduleGroup = new scheduler.CfnScheduleGroup(this, 'ScheduleGroup', {});
    this.schedulerDlq = new sqs.Queue(this, 'SchedulerDlq', { retentionPeriod: Duration.days(14), enforceSSL: true, encryption: sqs.QueueEncryption.SQS_MANAGED });
    const schedulerRole = new iam.Role(this, 'SchedulerInvokeRole', {
      assumedBy: new iam.PrincipalWithConditions(new iam.ServicePrincipal('scheduler.amazonaws.com'), { StringEquals: { 'aws:SourceAccount': stack.account } }),
      description: 'Lets EventBridge Scheduler start the jobs Lambda and nothing else',
    });
    this.jobsFunction.grantInvoke(schedulerRole);
    this.schedulerDlq.grantSendMessages(schedulerRole);
    const scheduleArn = `arn:${stack.partition}:scheduler:${stack.region}:${stack.account}:schedule/${this.scheduleGroup.ref}/*`;
    for (const role of [apiRole, drawRole]) {
      role.addToPolicy(new iam.PolicyStatement({ actions: ['scheduler:CreateSchedule', 'scheduler:UpdateSchedule', 'scheduler:DeleteSchedule'], resources: [scheduleArn] }));
      role.addToPolicy(
        new iam.PolicyStatement({
          actions: ['iam:PassRole'],
          resources: [schedulerRole.roleArn],
          conditions: { StringEquals: { 'iam:PassedToService': 'scheduler.amazonaws.com' } },
        }),
      );
    }
    const scheduling = {
      SCHEDULER_GROUP: this.scheduleGroup.ref,
      SCHEDULER_ROLE_ARN: schedulerRole.roleArn,
      JOBS_FUNCTION_ARN: this.jobsFunction.functionArn,
      SCHEDULER_DLQ_ARN: this.schedulerDlq.queueArn,
    };

    // Gift ideas: the flag and the permission travel together, and only to the api Lambda.
    const ideasOn = Boolean(props.ideasEnabled && props.bedrockModelId);
    if (ideasOn) {
      const model = props.bedrockModelId!;
      const base = model.replace(/^(us|eu|apac|global|us-gov)\./, ''); // cross-region profile ids start with a region group
      apiRole.addToPolicy(
        new iam.PolicyStatement({
          actions: ['bedrock:InvokeModel'],
          resources: [`arn:${stack.partition}:bedrock:*::foundation-model/${base}`, `arn:${stack.partition}:bedrock:${stack.region}:${stack.account}:inference-profile/${model}`],
        }),
      );
    }

    this.apiFunction = new NodejsFunction(this, 'ApiFunction', {
      ...common,
      entry: here('../functions/api/handler.ts'),
      handler: 'handler',
      role: apiRole,
      logGroup: apiLogs,
      memorySize: 256,
      timeout: Duration.seconds(10),
      environment: { ...common.environment, ...scheduling, ...(ideasOn ? { IDEAS_ENABLED: 'true', BEDROCK_MODEL_ID: props.bedrockModelId! } : {}) },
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
      environment: { ...common.environment, ...scheduling },
      description: 'Secret Santa draw, dropout repair and withdrawal after the draw',
    });

    // Daily at 02:00 India time (20:30 UTC): address and proof clean-up, pod closing, overdue draws.
    new events.Rule(this, 'DailyJobRule', {
      description: 'Starts the jobs Lambda once a day',
      schedule: events.Schedule.cron({ minute: '30', hour: '20' }),
      targets: [new targets.LambdaFunction(this.jobsFunction, { event: events.RuleTargetInput.fromObject({ task: 'daily' }), retryAttempts: 2 })],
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
    for (const [name, fn] of [['Api', this.apiFunction], ['DrawRepair', this.drawRepairFunction], ['Jobs', this.jobsFunction]] as const) {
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
    new CfnOutput(this, 'SchedulerDeadLetterQueue', { value: this.schedulerDlq.queueUrl, description: 'Schedule events that could not be delivered. Check it after a draw date' });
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
