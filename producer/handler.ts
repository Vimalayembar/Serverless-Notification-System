import { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import { randomUUID } from "crypto";
import {
    NotificationPayload,
    SQSNotificationMessage,
    NotificationRecord,
} from "../shared/types/notification";

const sqs = new SQSClient({ region: process.env.AWS_REGION ?? "us-east-1" });
const dynamo = DynamoDBDocumentClient.from(new DynamoDBClient({}));

export const handler = async (
    event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> => {
    if (!event.body) {
        return {
            statusCode: 400,
            body: JSON.stringify({ error: "Request body is required" }),
        };
    }

    const body: NotificationPayload = JSON.parse(event.body);

    if (!body.message || !body.email) {
        return {
            statusCode: 400,
            body: JSON.stringify({ error: "message and email are required" }),
        };
    }

    const userId = event.requestContext.authorizer?.jwt?.claims?.sub as string
        ?? "anonymous";
    const messageId = randomUUID();
    const now = new Date().toISOString();

    const sqsMessage: SQSNotificationMessage = {
        message: body.message,
        email: body.email,
        messageId,
        timestamp: now,
        userId,
    };

    const record: NotificationRecord = {
        userId,
        messageId,
        email: body.email,
        message: body.message,
        status: "PENDING",
        createdAt: now,
        updatedAt: now,
    };

    await Promise.all([
        sqs.send(
            new SendMessageCommand({
                QueueUrl: process.env.QUEUE_URL,
                MessageBody: JSON.stringify(sqsMessage),
            })
        ),
        dynamo.send(
            new PutCommand({
                TableName: process.env.TABLE_NAME,
                Item: record,
            })
        ),
    ]);

    return {
        statusCode: 200,
        body: JSON.stringify({ success: true, messageId }),
    };
};