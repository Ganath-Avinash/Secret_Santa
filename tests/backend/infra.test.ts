// @vitest-environment node
import { App, Stack } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import { describe, expect, it } from 'vitest';
import { SantaApi } from '../../amplify/infra/santa-api';
import { detectStage } from '../../amplify/infra/config';
import { ROUTES } from '../../amplify/functions/shared/route-table';

/** Synthesises the stack without bundling (no AWS account needed) and checks the template. */
function synth(stage: 'sandbox' | 'prod') {
  const app = new App({ context: { 'aws:cdk:bundling-stacks': [] } });
  const stack = new Stack(app, 'T', { env: { account: '111111111111', region: 'ap-south-1' } });
  const pool = new cognito.UserPool(stack, 'Pool');
  const client = pool.addClient('Client');
  new SantaApi(stack, 'SantaApi', { userPool: pool, userPoolClient: client, stage, allowedOrigins: ['https://app.example'] });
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

  it('has one customer-managed key with rotation, usable only by the two Lambda roles with an encryption context', () => {
    t.resourceCountIs('AWS::KMS::Key', 1);
    t.hasResourceProperties('AWS::KMS::Key', { EnableKeyRotation: true });
    const key = Object.values(t.findResources('AWS::KMS::Key'))[0] as { Properties: { KeyPolicy: { Statement: Array<Record<string, any>> } } };
    const stmts = key.Properties.KeyPolicy.Statement;
    const use = stmts.filter((s) => JSON.stringify(s.Action).includes('Decrypt'));
    expect(use).toHaveLength(2);
    for (const s of use) {
      expect(s.Action).toEqual(['kms:Encrypt', 'kms:Decrypt']);
      expect(JSON.stringify(s.Principal)).toContain('Role');
      expect(s.Condition['ForAllValues:StringEquals']['kms:EncryptionContextKeys']).toEqual(['groupId', 'userId']);
    }
    // The account root statement can manage the key but not use it.
    const root = stmts.find((s) => s.Sid === 'AccountMayManageButNotUseTheKey')!;
    expect(JSON.stringify(root.Action)).not.toMatch(/Encrypt|Decrypt|GenerateDataKey|ReEncrypt|CreateGrant|kms:\*/);
  });

  it('has two Node 22 Lambdas with 30 day log retention', () => {
    t.resourceCountIs('AWS::Lambda::Function', 2);
    t.hasResourceProperties('AWS::Lambda::Function', { Runtime: 'nodejs22.x', Handler: 'index.handler', Environment: { Variables: Match.objectLike({ TABLE_NAME: Match.anyValue(), KMS_KEY_ARN: Match.anyValue() }) } });
    const groups = Object.values(t.findResources('AWS::Logs::LogGroup')) as Array<{ Properties: { RetentionInDays: number } }>;
    expect(groups).toHaveLength(3);
    for (const g of groups) expect(g.Properties.RetentionInDays).toBe(30);
  });

  it('gives each Lambda DynamoDB access on this table and GSI1 only, and no wildcard resources', () => {
    const policies = Object.values(t.findResources('AWS::IAM::Policy')) as Array<{ Properties: { PolicyDocument: { Statement: Array<{ Action: string | string[]; Resource: unknown }> } } }>;
    expect(policies).toHaveLength(2);
    for (const p of policies) {
      for (const s of p.Properties.PolicyDocument.Statement) {
        expect(JSON.stringify(s.Resource)).not.toBe('"*"');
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
    expect(open.map((r) => r.Properties.RouteKey)).toEqual(['GET /v1/invites/{code}']);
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

  it('adds error alarms for both Lambdas', () => {
    t.resourceCountIs('AWS::CloudWatch::Alarm', 2);
  });

  it('picks prod for the main branch and sandbox otherwise', () => {
    expect(detectStage({ AWS_BRANCH: 'main' })).toBe('prod');
    expect(detectStage({ AWS_BRANCH: 'feature-x' })).toBe('sandbox');
    expect(detectStage({})).toBe('sandbox');
    expect(detectStage({ SANTA_STAGE: 'prod', AWS_BRANCH: 'x' })).toBe('prod');
  });
});
