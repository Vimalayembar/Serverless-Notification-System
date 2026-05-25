import { SQSEvent, SQSRecord } from "aws-lambda";
import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, UpdateCommand } from
    "@aws-sdk/lib-dynamodb";
import { SQSNotificationMessage } from "../shared/types/notification";

const sns = new SNSClient({ region: process.env.AWS_REGION ?? "us-east-1" });
const dynamo = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const processRecord = async (record: SQSRecord): Promise<void> => {
    const body: SQSNotificationMessage = JSON.parse(record.body);

    console.log("Processing notification", {
        messageId: body.messageId,
        email: body.email,
        timestamp: body.timestamp,
    });

    await sns.send(
        new PublishCommand({
            TopicArn: process.env.TOPIC_ARN,
            Message: body.message,
            Subject: "New Notification",
            MessageAttributes: {
                email: {
                    DataType: "String",
                    StringValue: body.email,
                },
            },
        })
    );

    await dynamo.send(
        new UpdateCommand({
            TableName: process.env.TABLE_NAME,
            Key: {
                userId: body.userId,
                messageId: body.messageId,
            },
            UpdateExpression: "SET #status = :status, updatedAt = :updatedAt",
            ExpressionAttributeNames: {
                "#status": "status",
            },
            ExpressionAttributeValues: {
                ":status": "DELIVERED",
                ":updatedAt": new Date().toISOString(),
            },
        })
    );

    console.log("Notification delivered", { messageId: body.messageId });
};

export const handler = async (event: SQSEvent): Promise<void> => {
    for (const record of event.Records) {
        await processRecord(record);
    }
};