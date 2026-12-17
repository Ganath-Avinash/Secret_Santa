import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { createAwsDeps } from '../shared/aws/deps';
import { DRAW_IMPLEMENTATIONS } from '../shared/implementations-draw';
import type { Deps } from '../shared/ports';
import { createRouter } from '../shared/router';

type H = (event: APIGatewayProxyEventV2) => Promise<APIGatewayProxyStructuredResultV2>;

/** Builds the handler for the given dependencies. Tests pass in-memory fakes. */
export const createHandler = (deps: Deps): H => createRouter('draw-repair', deps, DRAW_IMPLEMENTATIONS);

let cached: H | undefined;

/** Lambda entry point: the draw, the repair after a dropout, and a giver's withdrawal after the draw. */
export const handler: H = (event) => {
  cached ??= createHandler(createAwsDeps());
  return cached(event);
};
