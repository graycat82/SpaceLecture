declare const __INTEGRITY__:Record<string,string>

// The browser rejects a stale cache entry or a partially updated deployment.
export function resource(path:string,signal?:AbortSignal){
  const integrity=__INTEGRITY__[path]
  if(!integrity)throw Error(path)
  return fetch(import.meta.env.BASE_URL+path,{signal,integrity,cache:'no-cache'})
}
