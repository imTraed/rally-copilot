/* Android transport. The desktop browser keeps its normal fetch implementation. */
if(window.AndroidRally?.request){
  const pending=new Map();let serial=0;const originalFetch=window.fetch.bind(window);
  window.androidReply=(id,result)=>{const task=pending.get(id);if(!task)return;clearTimeout(task.timer);pending.delete(id);task.resolve(new Response(JSON.stringify(result.ok?result.data:{error:result.error}),{status:result.ok?200:502,headers:{'Content-Type':'application/json'}}));};
  window.fetch=(input,options={})=>{
    const url=new URL(typeof input==='string'?input:input.url,location.href);
    if(url.origin!==location.origin||!['/api/navigation/search','/api/navigation/route','/api/race-results'].includes(url.pathname))return originalFetch(input,options);
    return new Promise((resolve,reject)=>{const id=String(++serial);const timer=setTimeout(()=>{pending.delete(id);reject(new Error('La consulta tardó demasiado. Comprueba la conexión.'));},45000);pending.set(id,{resolve,reject,timer});try{AndroidRally.request(id,url.pathname+url.search,options.body||'');}catch(error){clearTimeout(timer);pending.delete(id);reject(error);}});
  };
}
