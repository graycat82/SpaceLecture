// Development-only local size, decode and visible RGB comparison.
import {createServer} from 'vite'
import {chromium} from 'playwright'
import {writeFile} from 'node:fs/promises'
const server=await createServer({server:{host:'127.0.0.1',port:0}})
await server.listen()
const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage()
  page.on('console',msg=>console.log(msg.text()))
  await page.goto(server.resolvedUrls.local[0]+'credits.html')
  const result=await page.evaluate(async()=>{
    const base=new URL('.',location.href).href
    const T=await import(base+'node_modules/three/build/three.module.js')
    const {KTX2Loader}=await import(base+'node_modules/three/examples/jsm/loaders/KTX2Loader.js')
    const renderer=new T.WebGLRenderer()
    const loader=new KTX2Loader().setTranscoderPath(base+'node_modules/three/examples/jsm/libs/basis/').detectSupport(renderer)
    const quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
      uniforms:{tex:{value:null}},vertexShader:'varying vec2 p; void main(){p=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:'uniform sampler2D tex;varying vec2 p;void main(){gl_FragColor=sRGBTransferOETF(texture2D(tex,p));}'
    }))
    const results=[]
    for(const name of ['4k_earth_daymap','4k_moon','milkyway-4k','jpl_jup1vss2']){
      let ref
      for(const ext of ['webp','ktx2']){
        const res=await fetch(base+'reports/phase18/codec/'+name+'.'+ext)
        if(!res.ok)throw Error(name)
        const bytes=await res.arrayBuffer(),times=[]
        let tex
        for(let i=0;i<3;i++){
          const start=performance.now()
          if(ext==='webp'){
            tex=new T.Texture(await createImageBitmap(new Blob([bytes])))
            tex.colorSpace=T.SRGBColorSpace
            tex.flipY=false
            tex.needsUpdate=true
          }else tex=await new Promise((resolve,reject)=>loader.parse(bytes.slice(0),resolve,reject))
          times.push(performance.now()-start)
          if(i<2){tex.dispose();tex.image.close?.()}
        }
        const {width:w,height:h}=tex.image
        const rt=new T.WebGLRenderTarget(w,h)
        const pixels=new Uint8Array(w*h*4)
        quad.material.uniforms.tex.value=tex
        renderer.setRenderTarget(rt)
        renderer.render(quad,new T.Camera())
        renderer.readRenderTargetPixels(rt,0,0,w,h,pixels)
        ref??=pixels
        let squared=0
        for(let i=0;i<pixels.length;i++)if(i%4!==3)squared+=(pixels[i]-ref[i])**2
        const psnr=squared?10*Math.log10(255**2*w*h*3/squared):null
        const gpu=tex.isCompressedTexture?tex.mipmaps.reduce((n,m)=>n+m.data.byteLength,0):Math.ceil(w*h*16/3)
        const item={name,ext,w,h,bytes:bytes.byteLength,times,gpu,format:tex.format,psnr}
        results.push(item)
        console.log(JSON.stringify(item))
        renderer.setRenderTarget(null)
        tex.dispose();tex.image.close?.();rt.dispose()
      }
    }
    loader.dispose()
    renderer.dispose()
    return results
  })
  await writeFile('reports/phase18/codec.json',JSON.stringify(result,null,2))
}finally{await browser.close();await server.close()}
