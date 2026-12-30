import { fileURLToPath } from "node:url";
import { Stack, Duration, RemovalPolicy, type StackProps } from "aws-cdk-lib";
import { Table, AttributeType, BillingMode } from "aws-cdk-lib/aws-dynamodb";
import { Queue } from "aws-cdk-lib/aws-sqs";
import { Runtime } from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, OutputFormat } from "aws-cdk-lib/aws-lambda-nodejs";
import { SqsEventSource } from "aws-cdk-lib/aws-lambda-event-sources";
import type { Construct } from "constructs";

export class OrderStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const table = new Table(this, "OrdersTable", {
      partitionKey: { name: "pk", type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "ttl",
      removalPolicy: RemovalPolicy.DESTROY, // fine for a demo, not for production
    });

    const dlq = new Queue(this, "OrdersDlq", { retentionPeriod: Duration.days(14) });

    const queue = new Queue(this, "OrdersQueue", {
      visibilityTimeout: Duration.seconds(180), // at least 6x the function timeout
      deadLetterQueue: { queue: dlq, maxReceiveCount: 5 },
    });

    const fn = new NodejsFunction(this, "OrderFunction", {
      entry: fileURLToPath(new URL("../../adapters/primary/handler.ts", import.meta.url)),
      handler: "handler",
      depsLockFilePath: fileURLToPath(new URL("../../../pnpm-lock.yaml", import.meta.url)),
      runtime: Runtime.NODEJS_22_X,
      timeout: Duration.seconds(30),
      environment: { TABLE_NAME: table.tableName },
      bundling: { format: OutputFormat.ESM },
    });

    table.grant(fn, "dynamodb:PutItem", "dynamodb:UpdateItem");

    fn.addEventSource(
      new SqsEventSource(queue, { batchSize: 10, reportBatchItemFailures: true }),
    );
  }
}
