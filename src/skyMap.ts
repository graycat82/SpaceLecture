import { resource } from './resource'
import { Vector2, Texture, RepeatWrapping, SRGBColorSpace, type WebGLRenderer } from 'three'

// Only BC7 was qualified. Unsupported formats keep the original WebP path.
async function compressed(renderer:WebGLRenderer,signal:AbortSignal,received:()=>void){
  const {KTX2Loader}=await import('three/examples/jsm/loaders/KTX2Loader.js')
  const response=await resource('maps/milkyway-4k.ktx2',signal)
  if(!response.ok)throw Error('KTX2')
  const data=await response.arrayBuffer()
  received()
  const loader=new KTX2Loader().detectSupport(renderer)
  let timer=0
  try{
    return await Promise.race([
      loader.init().then(()=>new Promise<Texture>((resolve,reject)=>loader.parse(data,resolve,reject))),
      new Promise<never>((_,reject)=>{timer=window.setTimeout(()=>reject(Error('Basis timeout')),10000)}),
    ])
  }finally{clearTimeout(timer);loader.dispose()}
}

// Allocate once, upload eight strips, then generate mipmaps on the last copy.
async function split(renderer:WebGLRenderer,texture:Texture,signal:AbortSignal){
  const image=texture.image as ImageBitmap
  texture.source.dataReady=false
  texture.mipmapsAutoUpdate=false
  renderer.initTexture(texture)
  for(let y=0;y<image.height;y+=512){
    await new Promise(requestAnimationFrame)
    signal.throwIfAborted()
    const part=await createImageBitmap(image,0,y,image.width,512)
    try{
      signal.throwIfAborted()
      texture.mipmapsAutoUpdate=y+512===image.height
      renderer.copyTextureToTexture(new Texture(part),texture,null,new Vector2(0,y))
    }finally{part.close()}
  }
  texture.source.dataReady=true
}

export function skyMap(renderer:WebGLRenderer,canvas:HTMLCanvasElement){
  const params=new URLSearchParams(location.search)
  const metrics=params.has('metrics')
  return async(file:string,_mask:boolean,signal:AbortSignal)=>{
    const small=file.includes('2k'),large=file.includes('8k')
    const start=performance.now() // network to publication
    let fetched=start
    let texture:Texture|undefined
    if(!small&&!large&&renderer.extensions.has('EXT_texture_compression_bptc')){
      try{
        const candidate=await compressed(renderer,signal,()=>{fetched=performance.now()})
        const image=candidate.image as {width:number,height:number}
        if(image.width===4096&&image.height===2048&&candidate.mipmaps?.length===13)texture=candidate
        else candidate.dispose()
      }catch{signal.throwIfAborted()}
    }
    if(!texture){
      const response=await resource('maps/'+file.replace('2k','4k'),signal)
      if(!response.ok)throw Error(file)
      const blob=await response.blob()
      fetched=performance.now()
      texture=new Texture(await createImageBitmap(blob,{imageOrientation:'flipY',
        ...(small?{resizeWidth:2048,resizeHeight:1024}:{})}))
      texture.flipY=false
    }
    texture.wrapS=RepeatWrapping
    texture.colorSpace=SRGBColorSpace
    texture.anisotropy=4
    texture.needsUpdate=true
    const decoded=performance.now()
    try{
      signal.throwIfAborted()
      if(large&&!(metrics&&params.get('upload')==='warm'))await split(renderer,texture,signal)
      else renderer.initTexture(texture)
      canvas.dataset.codec=texture.image instanceof ImageBitmap?'webp':'ktx2'
      if(metrics)canvas.dataset.upload=JSON.stringify({fetch:fetched-start,decode:decoded-fetched,upload:performance.now()-decoded})
      return texture
    }catch(error){
      texture.dispose()
      if(texture.image instanceof ImageBitmap)texture.image.close()
      throw error
    }
  }
}
