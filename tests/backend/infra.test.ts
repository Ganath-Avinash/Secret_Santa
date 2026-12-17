// @vitest-environment node
import { App, Stack } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import { describe, expect, it } from 'vitest';
import { SantaApi } from '../../amplify/infra/santa-api';
import { detectStage } from '../../amplify/infra/config';
import { ROUTES } from '../../amplify/functions/shared/route-table';

/** Synthesises the stack without bundling (no AWS account needed) and checks the template. */
function synth(stage: 'sandbox' | 'prod', extra: Partial<ConstructorParameters<typeof SantaApi>[2]> = {}) {
  const app = new App({ context: { 'aws:cdk:bundling-stacks': [] } });
  const stack = new Stack(app, 'T', { env: { account: '111111111111', region: 'ap-south-1' } });
  const pool = new cognito.UserPool(stack, 'Pool');
  const client = pool.addClient('Client');
  new SantaApi(stack, 'SantaApi', { userPool: pool, userPoolClient: client, stage, allowedOrigins: ['https://app.example'], ...extra });
  return Template.fromStack(stack);
}

describe('CDK stack', () => {
  const t = synth('prod');
  const sandbox = synth('sandbox');

  it('has one on-demand table with PK/SK, GSI1, point-in-time recovery and deletion protection in prod', () => {
    t.resourceCountIs('AWS::DynamoDB::Table', 1);
    t.hasResourceProperties('AWS::DynamoDB::Table', {
      KeySchema: [{ AttributeName: 'PK', KeyType: 'HASH' }, { AttributeName: 'SK', KeyType: 'RANGE' }],
      BillingMode: 'PAY_PER_REQUEST',
      PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true },
      DeletionProtectionEnabled: true,
      TimeToLiveSpecification: { AttributeName: 'ttl', Enabled: true },
      GlobalSecondaryIndexes: [
        Match.objectLike({
          IndexName: 'GSI1',
          KeySchema: [{ AttributeName: 'GSI1PK', KeyType: 'HASH' }, { AttributeName: 'GSI1SK', KeyType: 'RANGE' }],
          Projection: { ProjectionType: 'INCLUDE', NonKeyAttributes: ['status', 'role'] },
        }),
      ],
    });
    t.hasResource('AWS::DynamoDB::Table', { DeletionPolicy: 'Retain' });
    sandbox.hasResourceProperties('AWS::DynamoDB::Table', { DeletionProtectionEnabled: false });
    sandbox.hasResource('AWS::DynamoDB::Table', { DeletionPolicy: 'Delete' });
  });

  it('has one customer-managed key with rotation, usable only by the three Lambda roles with an encryption context', () => {
    t.resourceCountIs('AWS::KMS::Key', 1);
    t.hasResourceProperties('AWS::KMS::Key', { EnableKeyRotation: true });
    const key = Object.values(t.findResources('AWS::KMS::Key'))[0] as { Properties: { KeyPolicy: { Statement: Array<Record<string, any>> } } };
    const stmts = key.Properties.KeyPolicy.Statement;
    const use = stmts.filter((s) => JSON.stringify(s.Action).includes('Decrypt'));
    expect(use).toHaveLength(3);
    expect(use.map((s) => s.Sid).sort()).toEqual(['LambdaUseApi', 'LambdaUseDrawRepair', 'LambdaUseJobs']);
    for (const s of use) {
      expect(s.Action).toEqual(['kms:Encrypt', 'kms:Decrypt']);
      expect(JSON.stringify(s.Principal)).toContain('Role');
      expect(s.Condition['ForAllValues:StringEquals']['kms:EncryptionContextKeys']).toEqual(['groupId', 'userId']);
    }
    // The account root statement can manage the key but not use it.
    const root = stmts.find((s) => s.Sid === 'AccountMayManageButNotUseTheKey')!;
    expect(JSON.stringify(root.Action)).not.toMatch(/Encrypt|Decrypt|GenerateDataKey|ReEncrypt|CreateGrant|kms:\*/);
  });

  it('has three Node 22 Lambdas with 30 day log retention', () => {
    t.resourceCountIs('AWS::Lambda::Function', 3);
    t.hasResourceProperties('AWS::Lambda::Function', { Runtime: 'nodejs22.x', Handler: 'index.handler', Environment: { Variables: Match.objectLike({ TABLE_NAME: Match.anyValue(), KMS_KEY_ARN: Match.anyValue() }) } });
    const groups = Object.values(t.findResources('AWS::Logs::LogGroup')) as Array<{ Properties: { RetentionInDays: number } }>;
    expect(groups).toHaveLength(4);
    for (const g of groups) expect(g.Properties.RetentionInDays).toBe(30);
  });

  it('gives each Lambda DynamoDB access on this table and GSI1 only, and no wildcard resources', () => {
    const policies = Object.values(t.findResources('AWS::IAM::Policy')) as Array<{ Properties: { PolicyDocument: { Statement: Array<{ Action: string | string[]; Resource: unknown }> } } }>;
    expect(policies).toHaveLength(4); // three Lambda roles and the Scheduler role
    for (const p of policies) {
      for (const s of p.Properties.PolicyDocument.Statement) {
        expect(JSON.stringify(s.Resource)).not.toBe('"*"');
        expect(JSON.stringify(s.Action)).not.toMatch(/\*"|:\*/);
        expect(JSON.stringify(s.Action)).not.toMatch(/dynamodb:\*|dynamodb:Scan|dynamodb:DeleteTable|kms:/);
      }
    }
    const dynamo = JSON.stringify(policies);
    expect(dynamo).toContain('ConditionCheckItem');
    expect(dynamo).toContain('/index/GSI1');
  });

  it('has an HTTP API with a Cognito JWT authorizer and every route from the route table', () => {
    t.resourceCountIs('AWS::ApiGatewayV2::Api', 1);
    t.hasResourceProperties('AWS::ApiGatewayV2::Api', { ProtocolType: 'HTTP', CorsConfiguration: Match.objectLike({ AllowOrigins: ['https://app.example'] }) });
    t.hasResourceProperties('AWS::ApiGatewayV2::Authorizer', { AuthorizerType: 'JWT', IdentitySource: ['$request.header.Authorization'] });
    const routes = Object.values(t.findResources('AWS::ApiGatewayV2::Route')) as Array<{ Properties: { RouteKey: string; AuthorizationType: string } }>;
    expect(routes.map((r) => r.Properties.RouteKey).sort()).toEqual(ROUTES.map((r) => `${r.method} ${r.path}`).sort());
    const open = routes.filter((r) => r.Properties.AuthorizationType !== 'JWT');
    expect(open.map((r) => r.Properties.RouteKey)).toEqual(['GET /v1/invites/{code}', 'GET /v1/shared/{code}']);
  });

  it('throttles the stage and the sensitive routes, and keeps personal data out of access logs', () => {
    t.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
      StageName: '$default',
      DefaultRouteSettings: Match.objectLike({ ThrottlingRateLimit: 50, ThrottlingBurstLimit: 100 }),
      RouteSettings: Match.objectLike({ 'POST /v1/join': { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 10 }, 'POST /v1/groups/{id}/draw': { ThrottlingRateLimit: 2, ThrottlingBurstLimit: 5 } }),
      AccessLogSettings: Match.objectLike({ Format: Match.not(Match.stringLikeRegexp('sourceIp|identity|authorizer|queryString')) }),
    });
  });

  it('routes the draw, out and withdraw routes to the draw-repair Lambda only', () => {
    const integrations = t.findResources('AWS::ApiGatewayV2::Integration');
    expect(Object.keys(integrations)).toHaveLength(2);
    const routes = Object.values(t.findResources('AWS::ApiGatewayV2::Route')) as Array<{ Properties: { RouteKey: string; Target: unknown } }>;
    const targets = new Map(routes.map((r) => [r.Properties.RouteKey, JSON.stringify(r.Properties.Target)]));
    const draw = ['POST /v1/groups/{id}/draw', 'POST /v1/groups/{id}/members/{userId}/out', 'POST /v1/groups/{id}/leave-after-draw'];
    const drawTarget = targets.get(draw[0]!)!;
    for (const k of draw) expect(targets.get(k)).toBe(drawTarget);
    expect(targets.get('GET /v1/groups')).not.toBe(drawTarget);
  });

  it('outputs the API URL, user pool id and client id for the front end', () => {
    const out = t.findOutputs('*');
    expect(Object.keys(out)).toEqual(expect.arrayContaining([expect.stringContaining('ApiUrl'), expect.stringContaining('UserPoolId'), expect.stringContaining('UserPoolClientId')]));
  });

  it('adds error alarms for the three Lambdas', () => {
    t.resourceCountIs('AWS::CloudWatch::Alarm', 3);
  });

  it('picks prod for the main branch and sandbox otherwise', () => {
    expect(detectStage({ AWS_BRANCH: 'main' })).toBe('prod');
    expect(detectStage({ AWS_BRANCH: 'feature-x' })).toBe('sandbox');
    expect(detectStage({})).toBe('sandbox');
    expect(detectStage({ SANTA_STAGE: 'prod', AWS_BRANCH: 'x' })).toBe('prod');
  });

  describe('release 3: jobs, scheduling, email, ideas', () => {
    type Stmt = { Action: string | string[]; Resource: unknown; Condition?: Record<string, unknown> };
    const statementsByRole = (tpl: Template) => {
      const out: Array<{ role: string; stmt: Stmt }> = [];
      for (const p of Object.values(tpl.findResources('AWS::IAM::Policy')) as Array<{ Properties: { Roles: Array<{ Ref: string }>; PolicyDocument: { Statement: Stmt[] } } }>) {
        for (const stmt of p.Properties.PolicyDocument.Statement) out.push({ role: p.Properties.Roles.map((r) => r.Ref).join(','), stmt });
      }
      return out;
    };
    const actions = (s: Stmt) => ([] as string[]).concat(s.Action);

    it('creates a schedule group, a dead-letter queue and a Scheduler role that can only start the jobs Lambda', () => {
      t.resourceCountIs('AWS::Scheduler::ScheduleGroup', 1);
      t.hasResourceProperties('AWS::SQS::Queue', { MessageRetentionPeriod: 14 * 86_400, SqsManagedSseEnabled: true });
      t.hasResourceProperties('AWS::IAM::Role', {
        AssumeRolePolicyDocument: { Statement: [Match.objectLike({ Principal: { Service: 'scheduler.amazonaws.com' }, Condition: { StringEquals: { 'aws:SourceAccount': '111111111111' } } })] },
      });
      const schedRole = statementsByRole(t).filter((x) => x.role.includes('SchedulerInvokeRole'));
      expect(schedRole.flatMap((x) => actions(x.stmt)).sort()).toEqual(['lambda:InvokeFunction', 'sqs:GetQueueAttributes', 'sqs:GetQueueUrl', 'sqs:SendMessage'].sort());
    });

    it('lets only the api and draw-repair roles manage schedules in that group, and pass only the Scheduler role', () => {
      const all = statementsByRole(t);
      const withScheduler = all.filter((x) => actions(x.stmt).some((a) => a.startsWith('scheduler:')));
      expect(withScheduler.map((x) => x.role).sort().join('|')).toMatch(/ApiRole.*\|.*DrawRepairRole/);
      expect(withScheduler.some((x) => x.role.includes('JobsRole'))).toBe(false);
      for (const x of withScheduler) {
        expect(actions(x.stmt).sort()).toEqual(['scheduler:CreateSchedule', 'scheduler:DeleteSchedule', 'scheduler:UpdateSchedule']);
        expect(JSON.stringify(x.stmt.Resource)).toContain('schedule/');
      }
      const pass = all.filter((x) => actions(x.stmt).includes('iam:PassRole'));
      expect(pass).toHaveLength(2);
      for (const x of pass) expect(x.stmt.Condition).toEqual({ StringEquals: { 'iam:PassedToService': 'scheduler.amazonaws.com' } });
    });

    it('runs the jobs Lambda from a daily rule, with a 5 minute timeout', () => {
      t.hasResourceProperties('AWS::Events::Rule', { ScheduleExpression: 'cron(30 20 * * ? *)', Targets: [Match.objectLike({ Input: JSON.stringify({ task: 'daily' }) })] });
      t.hasResourceProperties('AWS::Lambda::Function', { Timeout: 300, Description: Match.stringLikeRegexp('jobs') });
    });

    it('gives the api and draw-repair Lambdas the schedule settings and the jobs Lambda neither', () => {
      const fns = Object.values(t.findResources('AWS::Lambda::Function')) as Array<{ Properties: { Description: string; Environment: { Variables: Record<string, unknown> } } }>;
      const env = (re: RegExp) => fns.find((f) => re.test(f.Properties.Description))!.Properties.Environment.Variables;
      for (const e of [env(/all routes except/), env(/dropout repair/)]) {
        expect(Object.keys(e)).toEqual(expect.arrayContaining(['SCHEDULER_GROUP', 'SCHEDULER_ROLE_ARN', 'JOBS_FUNCTION_ARN', 'SCHEDULER_DLQ_ARN']));
      }
      expect(env(/Secret Santa jobs/)).not.toHaveProperty('SCHEDULER_GROUP');
    });

    it('grants no SES permission and no ideas flag by default', () => {
      expect(statementsByRole(t).some((x) => actions(x.stmt).some((a) => a.startsWith('ses:') || a.startsWith('bedrock:')))).toBe(false);
      const fns = Object.values(t.findResources('AWS::Lambda::Function')) as Array<{ Properties: { Environment: { Variables: Record<string, unknown> } } }>;
      for (const f of fns) {
        expect(f.Properties.Environment.Variables).not.toHaveProperty('SES_FROM_ADDRESS');
        expect(f.Properties.Environment.Variables).not.toHaveProperty('IDEAS_ENABLED');
      }
    });

    it('with a sender address: SES send for the jobs role only, tied to that From address', () => {
      const on = synth('sandbox', { sesFromAddress: 'santa@example.com', sesRegion: 'ap-south-1' });
      const ses = statementsByRole(on).filter((x) => actions(x.stmt).some((a) => a.startsWith('ses:')));
      expect(ses).toHaveLength(1);
      expect(ses[0]!.role).toContain('JobsRole');
      expect(actions(ses[0]!.stmt)).toEqual(['ses:SendEmail']);
      expect(ses[0]!.stmt.Condition).toEqual({ StringEquals: { 'ses:FromAddress': 'santa@example.com' } });
      on.hasResourceProperties('AWS::Lambda::Function', { Environment: { Variables: Match.objectLike({ SES_FROM_ADDRESS: 'santa@example.com', SES_REGION: 'ap-south-1' }) } });
    });

    it('with the ideas flag and a model id: Bedrock invoke for the api role only, on that model only', () => {
      const flagOnly = synth('sandbox', { ideasEnabled: true });
      expect(statementsByRole(flagOnly).some((x) => actions(x.stmt).some((a) => a.startsWith('bedrock:')))).toBe(false);
      const on = synth('sandbox', { ideasEnabled: true, bedrockModelId: 'apac.example.model-v1:0' });
      const b = statementsByRole(on).filter((x) => actions(x.stmt).some((a) => a.startsWith('bedrock:')));
      expect(b).toHaveLength(1);
      expect(b[0]!.role).toContain('ApiRole');
      expect(actions(b[0]!.stmt)).toEqual(['bedrock:InvokeModel']);
      expect(JSON.stringify(b[0]!.stmt.Resource)).toContain('foundation-model/example.model-v1:0');
      on.hasResourceProperties('AWS::Lambda::Function', { Environment: { Variables: Match.objectLike({ IDEAS_ENABLED: 'true', BEDROCK_MODEL_ID: 'apac.example.model-v1:0' }) } });
    });
  });
});
