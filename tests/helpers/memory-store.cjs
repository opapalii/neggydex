class MemoryStore {
  enabled=true;
  documents=new Map();
  key=(id,pk)=>pk+'\0'+id;
  async ready() { return true }
  async get(id,pk) { return structuredClone(this.documents.get(this.key(id,pk))||null) }
  async create(document) {
    const key=this.key(document.id,document.pk);
    if(this.documents.has(key)) throw Object.assign(Error('conflict'),{statusCode:409});
    const created={...document,_etag:'0'};
    this.documents.set(key,structuredClone(created));
    return structuredClone(created);
  }
  async replace(document,options) {
    const key=this.key(document.id,document.pk);
    const current=this.documents.get(key);
    if(!current) throw Object.assign(Error('missing'),{statusCode:404});
    if(options?.accessCondition&&options.accessCondition.condition!==current._etag)throw Object.assign(Error('modified'),{statusCode:412});
    document={...document,_etag:String(Number(current._etag||0)+1)};
    this.documents.set(key,structuredClone(document));
    return structuredClone(document);
  }
  async delete(id,pk,options) {
    const key=this.key(id,pk),current=this.documents.get(key);
    if(current&&options?.accessCondition&&current._etag!==options.accessCondition.condition)throw Object.assign(Error('modified'),{statusCode:412});
    return this.documents.delete(key);
  }
  async query(spec,pk) {
    const params=Object.fromEntries((spec.parameters||[]).map(item=>[item.name,item.value]));
    let rows=[...this.documents.values()];
    if(pk!==undefined) rows=rows.filter(item=>item.pk===pk);
    if(params['@userId']) rows=rows.filter(item=>item.userId===params['@userId']);
    if(params['@type']) rows=rows.filter(item=>item.type===params['@type']);
    const contacts=Object.entries(params).filter(([key])=>key.startsWith('@contact')).map(([,value])=>value);
    if(contacts.length)rows=rows.filter(item=>contacts.includes(item.id));
    if(params['@id'])rows=rows.filter(item=>item.id===params['@id']);
    if(params['@player'])rows=rows.filter(item=>item.players.includes(params['@player']));
    if(params['@before'])rows=rows.filter(item=>item.historyKey<params['@before']);
    if(params['@ladder'])rows=rows.filter(item=>item.ladder===params['@ladder']);
    const order=spec.query.match(/ORDER BY c\.([\w.]+)( DESC)?/);
    if(order){
      const field=order[1].split('.');
      const value=item=>field.reduce((parent,key)=>parent?.[key],item);
      if(spec.query.includes('IS_DEFINED'))rows=rows.filter(item=>value(item)!==undefined);
      rows.sort((a,b)=>(Number(value(a)>value(b))-Number(value(a)<value(b)))*(order[2]?-1:1));
    }
    const limit=spec.query.match(/SELECT TOP (\d+)/)?.[1];
    if(limit)rows=rows.slice(0,Number(limit));
    return structuredClone(rows);
  }
  async batch(pk,operations) {
    const changed=new Map(this.documents);
    for(const operation of operations) {
      if(operation.operationType==='Create') {
        const doc={...operation.resourceBody,_etag:'0'},key=this.key(doc.id,doc.pk);
        if(doc.pk!==pk||changed.has(key)) throw Object.assign(Error('conflict'),{statusCode:409});
        changed.set(key,structuredClone(doc));
      } else if(operation.operationType==='Replace') {
        const key=this.key(operation.id,pk),current=changed.get(key);
        if(!current||current._etag!==operation.ifMatch)throw Object.assign(Error('modified'),{statusCode:412});
        changed.set(key,{...structuredClone(operation.resourceBody),_etag:String(Number(current._etag)+1)});
      } else if(operation.operationType==='Delete') {
        changed.delete(this.key(operation.id,pk));
      }
    }
    this.documents=changed;
    return {code:200};
  }
}

module.exports={MemoryStore};
