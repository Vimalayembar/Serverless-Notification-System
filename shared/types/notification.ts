export interface NotificationPayload {
    message: string;
    email: string;
}

export interface SQSNotificationMessage {
    message: string;
    email: string;
    messageId: string;
    timestamp: string;
    userId: string;
}

export type NotificationStatus = "PENDING" | "DELIVERED" | "FAILED";

export interface NotificationRecord {
    userId: string;
    messageId: string;
    email: string;
    message: string;
    status: NotificationStatus;
    createdAt: string;
    updatedAt: string;
}