import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const client = new S3Client({ region: process.env.awsRegion });
const bucket = () => process.env.bucketName!;
const prefix = () => process.env.s3Prefix!;

function fileKey(todoId: number, filename: string): string {
  return `${prefix()}/${todoId}/${filename}`;
}

export async function getUploadUrl(
  todoId: number,
  filename: string,
  contentType = "application/octet-stream",
  expiresIn = 3600
): Promise<{ url: string; key: string }> {
  const key = fileKey(todoId, filename);
  const command = new PutObjectCommand({
    Bucket: bucket(),
    Key: key,
    ContentType: contentType,
  });
  const url = await getSignedUrl(client, command, { expiresIn });
  return { url, key };
}

export async function getDownloadUrl(
  key: string,
  expiresIn = 3600
): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: bucket(),
    Key: key,
  });
  return getSignedUrl(client, command, { expiresIn });
}

export async function deleteFile(key: string): Promise<void> {
  await client.send(
    new DeleteObjectCommand({ Bucket: bucket(), Key: key })
  );
}
