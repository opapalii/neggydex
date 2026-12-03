import {CosmosClient} from '@azure/cosmos';
import {ManagedIdentityCredential} from '@azure/identity';

const unavailable=()=>Object.assign(Error('Cosmos DB no está configurado.'),{statusCode:503});
const missing=error=>error.statusCode===404||error.code===404;

export function createCosmosStore({
  endpoint=process.env.COSMOS_ENDPOINT,
  database=process.env.COSMOS_DATABASE,
  containerName=process.env.COSMOS_CONTAINER,
  createClient=options=>new CosmosClient(options)
}={}) {
  const enabled=!!(endpoint&&database&&containerName);
  let container,containerPromise;
  let retryAfter=0;

  async function getContainer() {
    if(!enabled) throw unavailable();
    if(Date.now()<retryAfter) throw unavailable();
    if(!containerPromise) {
      containerPromise=(async()=>{
        if(!container){
          const client=createClient({endpoint,aadCredentials:new ManagedIdentityCredential()});
          container=client.database(database).container(containerName);
        }
        const {resource}=await container.read();
        const paths=resource?.partitionKey?.paths;
        if(paths?.length!==1||paths[0]!=='/pk'||resource.defaultTtl>0) throw unavailable();
        return container;
      })().catch(error=>{containerPromise=undefined;retryAfter=Date.now()+5000;throw error});
    }
    return containerPromise;
  }

  return {
    enabled,
    async ready() { await getContainer();return true },
    async get(id,pk) {
      const container=await getContainer();
      try {
        return (await container.item(id,pk).read()).resource??null;
      } catch(error) {
        if(missing(error)) return null;
        throw error;
      }
    },
    async create(document) {
      const container=await getContainer();
      return (await container.items.create(document)).resource;
    },
    async replace(document,options) {
      const container=await getContainer();
      return (await container.item(document.id,document.pk).replace(document,options)).resource;
    },
    async delete(id,pk,options) {
      const container=await getContainer();
      try {
        await container.item(id,pk).delete(options);
        return true;
      } catch(error) {
        if(missing(error)) return false;
        throw error;
      }
    },
    async query(spec,pk) {
      const container=await getContainer();
      const options=pk===undefined?{}:{partitionKey:pk};
      return (await container.items.query(spec,options).fetchAll()).resources;
    },
    async batch(pk,operations) {
      const container=await getContainer();
      const result=await container.items.batch(operations,pk);
      const failed=result.result?.find(op=>op.statusCode>=400&&op.statusCode!==424);
      const status=failed?.statusCode??result.code;
      if(status>=400) throw Object.assign(Error('Falló la transacción de Cosmos DB.'),{statusCode:status});
      return result;
    }
  };
}
