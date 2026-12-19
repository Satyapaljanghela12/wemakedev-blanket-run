import { CreateTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  GetCommand,
  paginateQuery,
  PutCommand,
  TransactWriteCommand,
  type PutCommandInput,
} from '@aws-sdk/lib-dynamodb'

export type Kind = 'POINT' | 'REQUEST' | 'PICKUP'
export type TransactPut = {
  Put: Required<Pick<PutCommandInput, 'TableName' | 'Item' | 'ConditionExpression'>> &
    Pick<PutCommandInput, 'ExpressionAttributeNames' | 'ExpressionAttributeValues'>
}
const client = new DynamoDBClient({ endpoint: process.env.AWS_ENDPOINT_URL_DYNAMODB })
export const doc = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
})
const TableName = process.env.TABLE_NAME!
const pk = 'WINTER'
export const keyOf = (kind: Kind, id: string) => ({ pk, sk: kind + '#' + id }) as const

function unpack<T>({ pk, sk, ...item }: Record<string, unknown>) {
  return item as T
}
export async function getItem<T>(kind: Kind, id: string) {
  const { Item } = await doc.send(
    new GetCommand({ TableName, Key: keyOf(kind, id), ConsistentRead: true }),
  )
  return Item ? unpack<T>(Item) : undefined
}
export async function queryKind<T>(kind: Kind): Promise<T[]> {
  const rows: T[] = []
  const pages = paginateQuery(
    { client: doc },
    {
      TableName,
      ConsistentRead: true,
      KeyConditionExpression: 'pk = :drive AND begins_with(sk, :prefix)',
      ExpressionAttributeValues: { ':drive': pk, ':prefix': kind + '#' },
    },
  )
  for await (const page of pages) for (const item of page.Items ?? []) rows.push(unpack<T>(item))
  return rows
}
export function putNew(kind: Kind, item: { id: string }): TransactPut {
  return {
    Put: {
      TableName,
      Item: { ...item, ...keyOf(kind, item.id) },
      ConditionExpression: 'attribute_not_exists(sk)',
    },
  }
}
export function putIfVersion(kind: Kind, item: { id: string }, version: number): TransactPut {
  return {
    Put: {
      ...putNew(kind, item).Put,
      ConditionExpression: '#v = :v',
      ExpressionAttributeNames: { '#v': 'version' },
      ExpressionAttributeValues: { ':v': version },
    },
  }
}
export async function transact(items: TransactPut[]) {
  await doc.send(new TransactWriteCommand({ TransactItems: items }))
}
export async function putOne(p: TransactPut) {
  await doc.send(new PutCommand(p.Put))
}
export async function createTable() {
  try {
    await client.send(
      new CreateTableCommand({
        TableName,
        BillingMode: 'PAY_PER_REQUEST',
        AttributeDefinitions: [
          { AttributeName: 'pk', AttributeType: 'S' },
          { AttributeName: 'sk', AttributeType: 'S' },
        ],
        KeySchema: [
          { AttributeName: 'pk', KeyType: 'HASH' },
          { AttributeName: 'sk', KeyType: 'RANGE' },
        ],
      }),
    )
  } catch (e) {
    if (!(e instanceof Error && e.name === 'ResourceInUseException')) throw e
  }
}
