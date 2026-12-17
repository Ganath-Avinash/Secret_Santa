import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { createAwsDeps } from '../shared/aws/deps';
import { API_IMPLEMENTATIONS } from '../shared/implementations-api';
import type { Deps } from '../shared/ports';
import { createRouter } from '../shared/router';

type H = (event: APIGatewayProxyEventV2) => Promise<APIGatewayProxyStructuredResultV2>;

/** Builds the handler for the given dependencies. Tests pass in-memory fakes. */
export const createHandler = (deps: Deps): H => createRouter('api', deps, API_IMPLEMENTATIONS);

let cached: H | undefined;

/** Lambda entry point. AWS clients are created on the first request and reused. */
export const handler: H = (event) => {
  cached ??= createHandler(createAwsDeps());
  return cached(event);
};
