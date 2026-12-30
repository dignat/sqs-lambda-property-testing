import { createHandler} from "../../src/handler";
import { createDynamoOrderStore } from "../secondary/dynamo-store";


const tableName = process.env.TABLE_NAME;

if (!tableName) throw new Error('TABLE_NAME is not set');

// created once per execution env, so warm invocations reuse the client
export const handler = createHandler(createDynamoOrderStore(tableName));