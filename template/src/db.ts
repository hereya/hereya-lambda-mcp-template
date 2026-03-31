import { RDSDataClient, ExecuteStatementCommand } from "@aws-sdk/client-rds-data";

const client = new RDSDataClient({ region: process.env.awsRegion });

export async function sql(query: string, params?: any[]) {
  return client.send(
    new ExecuteStatementCommand({
      resourceArn: process.env.clusterArn,
      secretArn: process.env.secretArn,
      database: process.env.databaseName,
      sql: query,
      parameters: params,
    })
  );
}

export async function initDb() {
  await sql(`
    CREATE TABLE IF NOT EXISTS todos (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      done BOOLEAN DEFAULT FALSE,
      file_key TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);
}
