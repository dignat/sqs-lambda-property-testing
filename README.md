# sqs-lambda-property-testing
Companion repo for an article on property-based testing of an SQS-triggered
AWS Lambda with [fast-check](https://github.com/dubzzz/fast-check). It also
includes a DynamoDB store and an AWS CDK stack, so the handler can be deployed.

## Run
```sh
nvm use
pnpm install
pnpm test
pnpm typecheck
```

## Layout
| File | Role |
| --- | --- |
| `app/src/order-event.ts` | Zod schema for the message contract |
| `app/src/order-core.ts` | Pure business logic (commutative, no I/O) |
| `app/src/order-store.ts` | `OrderStore` interface and in-memory fake with outage simulation |
| `app/src/handler.ts` | Correct handler using partial batch responses |
| `app/src/buggy-handler.ts` | The planted bug: `break` on first failure silently drops the rest |
| `app/src/testing/scenario.ts` | Generators (duplicates, poison, outages) and the reference model |
| `app/src/testing/properties.ts` | The six properties |
| `app/src/example-based.test.ts` | Ordinary tests that pass on the buggy handler too |
| `app/src/handler.properties.test.ts` | Properties against the correct handler |
| `app/src/planted-bug.test.ts` | Properties against the buggy handler: must fail, with shrunk counterexamples |
| `app/adapters/secondary/dynamo-store.ts` | DynamoDB `OrderStore`: one transaction writes an idempotency marker and updates the order |
| `app/adapters/primary/handler.ts` | Lambda entry point: wires the DynamoDB store into `createHandler` |
| `app/infra/` | CDK app: table, queue, dead-letter queue, Lambda, SQS trigger |

See the counterexamples fast-check finds:
```sh
pnpm vitest run app/src/planted-bug.test.ts --reporter=verbose --silent=false
```

## Deploy
Requires AWS credentials configured for the target account and region.
```sh
cd app/infra
npx cdk bootstrap   # once per account and region
npx cdk synth       # optional: print the CloudFormation template
npx cdk deploy
```
The stack is named `SqsOrderProcessor`. CDK enables `ReportBatchItemFailures`
on the event source mapping, which the handler requires. The function reads the
table name from the `TABLE_NAME` environment variable, which the stack sets.

## Test in AWS
In the SQS console, open the main queue, choose **Send and receive messages**,
and send:
```json
{"eventId":"e1","orderId":"o1","type":"item_added","amountCents":500}
```
Then check the DynamoDB table: `ORDER#o1` should have `totalCents = 500`, and
`EVENT#e1` marks the event as processed. Sending the same message again must
not change the total. A body that is not valid JSON ends up in the dead-letter
queue after 5 receives.

To test the Lambda directly, use the console **Test** tab with an SQS-shaped
event. The response lists the failed message IDs in `batchItemFailures`.

## Clean up
```sh
cd app/infra
npx cdk destroy
```
This deletes the table and its data. The Lambda log group
(`/aws/lambda/<function name>`) stays behind and must be deleted separately.
The `CDKToolkit` bootstrap stack and its S3 bucket also remain, and can be
removed by hand.
