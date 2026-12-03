const test=require('node:test');
const assert=require('node:assert/strict');
const {createCosmosStore}=require('../online/store.mjs');

test('Cosmos store fails closed when database configuration is missing',async()=>{
  const store=createCosmosStore({endpoint:'',database:'',containerName:''});
  assert.equal(store.enabled,false);
  await assert.rejects(store.ready(),{statusCode:503});
});

test('Cosmos store reads configured resources without creating Azure resources',async()=>{
  const calls=[];
  const client={
    database(id) {
      calls.push(['database',id]);
      return {
        read:async()=>calls.push(['database.read']),
        container(name) {
          calls.push(['container',name]);
          return {
            read:async()=>{calls.push(['container.read']);return {resource:{partitionKey:{paths:['/pk']}}}},
            item:(id,pk)=>({
              read:async()=>({resource:{id,pk}}),
              delete:async()=>calls.push(['delete',id,pk])
            }),
            items:{
              create:async item=>({resource:item}),
              query:(_spec,options)=>({fetchAll:async()=>({resources:[options]})}),
              batch:async(_ops,pk)=>({code:200,pk})
            }
          };
        }
      };
    }
  };
  const store=createCosmosStore({
    endpoint:'https://example.documents.azure.com',database:'trainer',containerName:'records',
    createClient:options=>{calls.push(['client',options]);return client}
  });
  assert.equal(await store.ready(),true);
  assert.deepEqual(await store.get('user-1','user-1'),{id:'user-1',pk:'user-1'});
  assert.deepEqual(await store.create({id:'u',pk:'u'}),{id:'u',pk:'u'});
  assert.deepEqual(await store.query('SELECT * FROM c','u'),[{partitionKey:'u'}]);
  assert.equal((await store.batch('u',[])).pk,'u');
  await store.delete('u','u');
  assert.deepEqual(calls.slice(0,4).map(call=>call[0]),['client','database','container','container.read']);
  assert.equal(calls[0][1].aadCredentials.constructor.name,'ManagedIdentityCredential');
  assert.equal(calls.some(([name])=>name.includes('createIfNotExists')),false);
});

test('metadata failures stay unavailable and successive probes share a single attempt',async()=>{
  let reads=0;
  const store=createCosmosStore({
    endpoint:'https://example.documents.azure.com',database:'trainer',containerName:'records',
    createClient:()=>({database:()=>({container:()=>({read:async()=>{
      reads++;
      throw Object.assign(Error('Missing container'),{code:404});
    }})})})
  });
  await assert.rejects(store.get('account','user'),{code:404});
  await assert.rejects(store.ready(),{statusCode:503});
  assert.equal(reads,1);
});

test('rejects default expiration of permanent accounts and reports failed batch operations',async()=>{
  let ttl=3600;
  const container={
    read:async()=>({resource:{partitionKey:{paths:['/pk']},defaultTtl:ttl}}),
    items:{batch:async()=>({code:207,result:[{statusCode:424},{statusCode:409}]})}
  };
  const make=()=>createCosmosStore({
    endpoint:'https://example.documents.azure.com',database:'trainer',containerName:'records',
    createClient:()=>({database:()=>({container:()=>container})})
  });
  await assert.rejects(make().ready(),{statusCode:503});
  ttl=-1;
  await assert.rejects(make().batch('user',[]),{statusCode:409});
});
