import {CosmosClient} from '@azure/cosmos';
import {DefaultAzureCredential} from '@azure/identity';

const unavailable=()=>Object.assign(Error('Cosmos DB no está configurado.'),{statusCode:503});
const missing=error=>error.statusCode===404||error.code===404;

export function createCosmosStore({
  endpoint=process.env.COSMOS_ENDPOINT,
  database=process.env.COSMOS_DATABASE,
  containerName=process.env.COSMOS_CONTAINER,
  key=process.env.COSMOS_KEY,
  createClient=options=>new CosmosClient(options)
}={}) {
  const enabled=!!(endpoint&&database&&containerName);
  let containerPromise;

  async function getContainer() {
    if(!enabled) throw unavailable();
    if(!containerPromise) {
      containerPromise=(async()=>{
        const client=createClient(key?{endpoint,key}:{endpoint,aadCredentials:new DefaultAzureCredential()});
        const db=client.database(database),container=db.container(containerName);
        await db.read();
        const {resource}=await container.read();
        const paths=resource?.partitionKey?.paths;
        if(paths?.length!==1||paths[0]!=='/pk') throw unavailable();
        return {client,container};
      })().catch(error=>{containerPromise=undefined;throw error});
    }
    return containerPromise;
  }

  return {
    enabled,
    async ready() { await getContainer();return true },
    async get(id,pk) {
      try {
        const {container}=await getContainer();
        return (await container.item(id,pk).read()).resource??null;
      } catch(error) {
        if(missing(error)) return null;
        throw error;
      }
    },
    async create(document) {
      const {container}=await getContainer();
      return (await container.items.create(document)).resource;
    },
    async replace(document,options) {
      const {container}=await getContainer();
      return (await container.item(document.id,document.pk).replace(document,options)).resource;
    },
    async delete(id,pk,options) {
      const {container}=await getContainer();
      try {
        await container.item(id,pk).delete(options);
        return true;
      } catch(error) {
        if(missing(error)) return false;
        throw error;
      }
    },
    async query(spec,pk) {
      const {container}=await getContainer();
      const options=pk===undefined?{}:{partitionKey:pk};
      return (await container.items.query(spec,options).fetchAll()).resources;
    },
    async batch(pk,operations) {
      const {container}=await getContainer();
      const result=await container.items.batch(operations,pk);
      if(result.code>=400) throw Object.assign(Error('Falló la transacción de Cosmos DB.'),{statusCode:result.code});
      return result;
    }
  };
}
