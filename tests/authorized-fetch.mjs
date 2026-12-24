/** Opt-in authentication for integration tests; the password is supplied at runtime only. */
const native=globalThis.fetch.bind(globalThis);
export async function authorizeTestFetch(origin){
 const password=process.env.BOARD_TEST_PASSWORD;if(!password)throw Error('Set BOARD_TEST_PASSWORD to run protected integration tests');
 const response=await native(origin+'/api/access',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})});if(!response.ok)throw Error('Test board authentication failed ('+response.status+')');const cookie=response.headers.getSetCookie().find(value=>/^(?:__Host-)?trilk-access=/.test(value))?.split(';')[0];if(!cookie)throw Error('Test session cookie missing');const target=new URL(origin).origin;
 globalThis.fetch=(input,init)=>{const request=new Request(input,init);if(new URL(request.url).origin!==target)return native(request);const headers=new Headers(request.headers);if(!headers.has('cookie'))headers.set('cookie',cookie);return native(new Request(request,{headers}));};return()=>{globalThis.fetch=native;};
}

/** A clear is conditional on the exact snapshot the test just observed. */
export async function clearTestBoard(endpoint) {
  const post = async body => {
    const response = await fetch(endpoint, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if (!response.ok) throw Error('Test clear failed ('+response.status+')');
    return response.json();
  };
  const {room} = await post({op:'sync',client:crypto.randomUUID(),cursor:-1,protocol:3,heartbeat:false});
  return post({op:'clear',operationId:crypto.randomUUID(),expectedRevision:room.revision,generation:room.generation});
}
