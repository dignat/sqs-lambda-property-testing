import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import type { OrderEvent } from "../../src/order-event";
import type { OrderStore } from "../../src/order-store";

const IDEMPOTENCY_TTL_SECONDS = 15 * 24 * 60 * 60; // SQS keeps messages 14 days at most

export function createDynamoOrderStore(
  tableName: string,
  client = DynamoDBDocumentClient.from(new DynamoDBClient({})),
): OrderStore {
  return {
    async recordEvent(event) {
      const now = Math.floor(Date.now() / 1000);
      try {
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              // Index 0: idempotency marker. Fails if this eventId was already recorded.
              {
                Put: {
                  TableName: tableName,
                  Item: { pk: `EVENT#${event.eventId}`, ttl: now + IDEMPOTENCY_TTL_SECONDS },
                  ConditionExpression: "attribute_not_exists(pk)",
                },
              },
              // Index 1: order update, atomic and order-independent.
              {
                Update: {
                  TableName: tableName,
                  Key: { pk: `ORDER#${event.orderId}` },
                  ...updateFor(event),
                },
              },
            ],
          }),
        );
        return "applied";
      } catch (err) {
        if (
          err instanceof TransactionCanceledException &&
          err.CancellationReasons?.[0]?.Code === "ConditionalCheckFailed"
        ) {
          return "duplicate";
        }
        throw err; // throttling, timeouts: the handler reports a batch item failure
      }
    },
  };
}

/** Both branches touch both attributes, so every order item has the same shape. */
function updateFor(event: OrderEvent) {
  switch (event.type) {
    case "item_added":
      return {
        UpdateExpression: "ADD totalCents :amount SET cancelled = if_not_exists(cancelled, :false)",
        ExpressionAttributeValues: { ":amount": event.amountCents, ":false": false },
      };
    case "cancelled":
      return {
        UpdateExpression: "ADD totalCents :zero SET cancelled = :true",
        ExpressionAttributeValues: { ":zero": 0, ":true": true },
      };
  }
}
