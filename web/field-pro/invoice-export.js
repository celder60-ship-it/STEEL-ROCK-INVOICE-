/* Offline, single-page Letter invoice exports shared by Android, iOS and Safari.
   The same invoice data and calculation functions drive both export formats. */
(function () {
  'use strict';
  const W=612,H=792,DPI=300;
  const left=42,right=588,width=right-left;
  const fmt=n=>money(n);
  const textValue=v=>String(v??'');
  const canvasBlob=(canvas,type,quality)=>new Promise((resolve,reject)=>{
    canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Could not generate file.')),type,quality);
  });
  function wrap(ctx,value,maxWidth){
    const lines=[];
    for(const para of textValue(value).split(/\r?\n/)){
      let line='';
      for(const word of para.split(/\s+/)){
        let next=line?line+' '+word:word;
        if(ctx.measureText(next).width<=maxWidth){line=next;continue}
        if(line){lines.push(line);line=''}
        for(const ch of word){
          if(line&&ctx.measureText(line+ch).width>maxWidth){lines.push(line);line=''}
          line+=ch;
        }
      }
      lines.push(line);
    }
    return lines.length?lines:[''];
  }
  function font(ctx,size,bold=false){ctx.font=(bold?'bold ':'')+size+'px Arial, sans-serif'}
  function label(ctx,value,x,y,size=8,bold=false,align='left'){
    font(ctx,size,bold);ctx.fillStyle='#111';ctx.textAlign=align;ctx.textBaseline='top';ctx.fillText(textValue(value),x,y);
    ctx.textAlign='left';
  }
  function fit(ctx,value,x,y,w,h,size=10,bold=false,align='left',min=6.5){
    for(let s=size;s>=min-.01;s-=.5){
      font(ctx,s,bold);
      const lines=wrap(ctx,value,w),lh=s*1.13;
      if(lines.length*lh<=h+.01){
        ctx.fillStyle='#111';ctx.textBaseline='top';ctx.textAlign=align;
        lines.forEach((line,i)=>ctx.fillText(line,x+(align==='right'?w:align==='center'?w/2:0),y+i*lh));
        ctx.textAlign='left';return;
      }
    }
    throw new Error('Some invoice text is too long for a single page. Shorten the description or remove lines, then try again.');
  }
  function border(ctx,x,y,w,h){ctx.strokeStyle='#111';ctx.lineWidth=.65;ctx.strokeRect(x,y,w,h)}
  function imageReady(img){
    if(!img)return Promise.resolve(false);
    if(img.complete)return Promise.resolve(img.naturalWidth>0);
    return new Promise(resolve=>{img.addEventListener('load',()=>resolve(true),{once:true});img.addEventListener('error',()=>resolve(false),{once:true})});
  }
  async function renderInvoice(inv,pageRows=null,pageNumber=1,pageCount=1){
    const canvas=document.createElement('canvas');
    canvas.width=2550;canvas.height=3300;
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx)throw new Error('Image export is unavailable on this device.');
    ctx.scale(DPI/72,DPI/72);
    ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);
    const logo=new Image();const src=safeCompanyLogo(inv.business?.logo);if(src)logo.src=src;
    const wm=logo,hasLogo=Boolean(src)&&await imageReady(logo),hasWatermark=hasLogo;
    // Watermark is anchored to the Letter page, not to changing line-item rows.
    if(hasWatermark){
      ctx.save();ctx.translate(W/2,H/2);ctx.rotate(-12*Math.PI/180);
      ctx.globalAlpha=.08;
      const iw=W*.78,ih=iw*wm.naturalHeight/wm.naturalWidth;
      ctx.drawImage(wm,-iw/2,-ih/2,iw,ih);
      ctx.restore();
    }
    ctx.strokeStyle='#111';ctx.lineWidth=2.2;ctx.beginPath();ctx.moveTo(26,26);ctx.lineTo(26,766);ctx.stroke();
    ctx.lineWidth=.7;ctx.beginPath();ctx.moveTo(30,26);ctx.lineTo(30,766);ctx.stroke();
    ctx.save();ctx.translate(18,441);ctx.rotate(-Math.PI/2);ctx.fillStyle='#fff';ctx.fillRect(-99,-11,198,15);
    label(ctx,'INVOICE',0,-9,10,true,'center');ctx.restore();
    if(hasLogo){const scale=Math.min(292/logo.naturalWidth,90/logo.naturalHeight);ctx.drawImage(logo,left,30,logo.naturalWidth*scale,logo.naturalHeight*scale)}
    else fit(ctx,inv.business?.name||'Your company',left,30,320,80,18,true);
    label(ctx,'INVOICE',right,26,10,true,'right');
    fit(ctx,inv.number,420,42,168,27,22,true,'right');
    border(ctx,413,72,175,24);label(ctx,'DATE',418,79,8,true);fit(ctx,inv.date,459,78,124,17,10);
    border(ctx,413,96,175,26);label(ctx,'TAX REG NO.',418,103,7,true);fit(ctx,inv.business?.tax,473,101,110,19,9);

    const boxY=132,half=width/2,fieldH=31;
    const company=inv.business||{};
    const fields=[
      [['SHIP TO / EXPÉDIER À',company.name],['ADDRESS / ADRESSE',company.address],['EMAIL',company.email],['PHONE',company.phone]],
      [['SOLD TO / VENDU À',inv.customer],['ADDRESS / ADRESSE',inv.address],['EMAIL / PHONE',inv.contact],['JOB / SITE LOCATION',inv.location]]
    ];
    fields.forEach((group,side)=>group.forEach(([name,value],i)=>{
      const x=left+side*half,y=boxY+i*fieldH;
      border(ctx,x,y,half,fieldH);fit(ctx,name,x+5,y+3,74,25,7.5,true);
      fit(ctx,value,x+83,y+4,half-88,24,9.5);
    }));
    const detailY=262,detailH=36;
    let dx=left;
    const details=[["CUSTOMER'S ORDER",inv.po,.26],['SOLD BY',inv.soldBy,.22],['TERMS',inv.terms,.22],['FOB',inv.fob,.15],['VIA',inv.via,.15]];
    for(const [name,value,fraction] of details){
      const w=width*fraction;
      border(ctx,dx,detailY,w,detailH);fit(ctx,name,dx+4,detailY+4,w-8,12,7.5,true);
      fit(ctx,value,dx+4,detailY+16,w-8,17,9);dx+=w;
    }

    const tableY=305,headH=23,footerY=690,bodyY=tableY+headH;
    const rows=pageRows||inv.rows||[];
    const colWidths=[.10,.46,.16,.10,.18].map(x=>x*width);
    const colX=[left];for(let i=0;i<colWidths.length;i++)colX.push(colX[i]+colWidths[i]);
    const available=footerY-bodyY-12;
    let rowSize=9.5,heights=[];
    function measureRows(size){
      font(ctx,size);
      return rows.map(r=>{
        const lines=Math.max(wrap(ctx,r.description,colWidths[1]-8).length,wrap(ctx,r.unit,colWidths[3]-8).length,wrap(ctx,r.qty,colWidths[0]-8).length,wrap(ctx,r.price,colWidths[2]-8).length,wrap(ctx,r._amount??(r.qty!==''&&r.price!==''?fmt(lineCents(inv,inv.rows.indexOf(r))/100):''),colWidths[4]-8).length);
        return Math.max(16,lines*(size*1.13)+6);
      });
    }
    for(;rowSize>=7;rowSize-=.5){
      heights=measureRows(rowSize);
      if(heights.reduce((a,b)=>a+b,0)<=available)break;
    }
    if(rowSize<7)throw new Error('Too many invoice lines for one Letter page. Delete unused lines or shorten descriptions.');
    const spare=Math.max(0,available-heights.reduce((a,b)=>a+b,0));
    const extra=rows.length?Math.min(4,spare/rows.length):0;
    heights=heights.map(h=>h+extra);
    ctx.fillStyle='#171717';ctx.fillRect(left,tableY,width,headH);
    const headings=['QUANTITY','DESCRIPTION','PRICE','UNIT','AMOUNT'];
    headings.forEach((title,i)=>{
      ctx.fillStyle='#fff';font(ctx,8,true);ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillText(title,colX[i]+colWidths[i]/2,tableY+headH/2);
      if(i){ctx.strokeStyle='#fff';ctx.lineWidth=.5;ctx.beginPath();ctx.moveTo(colX[i],tableY);ctx.lineTo(colX[i],bodyY);ctx.stroke()}
    });ctx.textAlign='left';
    let y=bodyY;
    rows.forEach((r,i)=>{
      const h=heights[i];
      const values=[r.qty,r.description,r.price,r.unit,r._amount??(r.qty!==''&&r.price!==''?fmt(lineCents(inv,inv.rows.indexOf(r))/100):'')];
      for(let c=0;c<5;c++){
        border(ctx,colX[c],y,colWidths[c],h);
        fit(ctx,values[c],colX[c]+4,y+3,colWidths[c]-8,h-5,rowSize,false,c===4||c===2?'right':c===0?'center':'left',7);
      }
      y+=h;
    });
    if(!rows.length){border(ctx,left,bodyY,width,20)}
    if(pageNumber<pageCount){label(ctx,'Continued on next page · Page '+pageNumber+' of '+pageCount,right,730,10,true,'right');return canvas;}
    const noteW=width*.63-8,totX=left+noteW+8,totW=right-totX,footH=69;
    border(ctx,left,footerY,noteW,footH);label(ctx,'NOTES / PAYMENT INSTRUCTIONS',left+6,footerY+6,8,true);
    fit(ctx,inv.notes,left+6,footerY+19,noteW-12,footH-24,10);
    const totalsData=totals(inv);
    [['SUBTOTAL',fmt(totalsData.subtotal)],['GST / TAX '+bounded(inv.gst??inv.business?.gstRate,0,100,5)+'%',fmt(totalsData.gst)],['TOTAL DUE (CAD)',fmt(totalsData.total)]].forEach(([name,value],i)=>{
      const yy=footerY+i*23;
      if(i===2){ctx.fillStyle='#171717';ctx.fillRect(totX,yy,totW,23);ctx.fillStyle='#fff';font(ctx,10,true);ctx.textBaseline='middle';ctx.textAlign='left';ctx.fillText(name,totX+6,yy+11.5);ctx.textAlign='right';ctx.fillText(value,right-6,yy+11.5);ctx.textAlign='left'}
      else{border(ctx,totX,yy,totW,23);label(ctx,name,totX+6,yy+7,8,true);fit(ctx,value,totX+100,yy+6,totW-106,17,10,true,'right')}
    });
    label(ctx,textValue(inv.business?.name)+'  |  Invoice '+textValue(inv.number)+(pageCount>1?' · Page '+pageNumber+' of '+pageCount:''),right,770,7,false,'right');
    return canvas;
  }

  // A standard PDF 1.4 document with a single 612 × 792-point page and embedded
  // high-resolution JPEG of the very same sheet. Byte offsets are calculated
  // from the binary stream, so the xref remains valid for any image contents.
  async function renderPages(inv){
    try{return [await renderInvoice(inv)]}catch(e){
      if(!/Too many invoice lines/.test(e.message))throw e;
    }
    const rows=(inv.rows||[]).map((r,i)=>({...r,_amount:r.qty!==''&&r.price!==''?fmt(lineCents(inv,i)/100):''}))
      .filter(r=>[r.description,r.qty,r.price,r.unit,r._amount].some(v=>String(v??'').trim()));
    const measure=document.createElement('canvas').getContext('2d');font(measure,9.5);
    const colWidths=[.10,.46,.16,.10,.18].map(x=>x*width),maxHeight=350;
    const parts=[];
    for(const r of rows){
      const lines=wrap(measure,r.description,colWidths[1]-8);
      for(let i=0;i<Math.max(1,lines.length);i+=22){
        const first=i===0;
        parts.push({...r,description:lines.slice(i,i+22).join('\n'),qty:first?r.qty:'',price:first?r.price:'',unit:first?r.unit:'',_amount:first?r._amount:''});
      }
    }
    const groups=[];let group=[],used=0;
    for(const r of parts){
      const lines=Math.max(...[r.qty,r.description,r.price,r.unit,r._amount].map((v,i)=>wrap(measure,v,colWidths[i]-8).length));
      const h=Math.max(16,lines*9.5*1.13+6);
      if(group.length&&used+h>maxHeight){groups.push(group);group=[];used=0}
      group.push(r);used+=h;
    }
    if(group.length||!groups.length)groups.push(group);
    const canvases=[];
    for(let i=0;i<groups.length;i++)canvases.push(await renderInvoice(inv,groups[i],i+1,groups.length));
    return canvases;
  }
  async function createPDF(canvases){
    const encoder=new TextEncoder(),parts=[],offsets=[0];let n=0;
    function add(v){const b=typeof v==='string'?encoder.encode(v):v;parts.push(b);n+=b.length}
    function obj(id,data){offsets[id]=n;add(id+' 0 obj\n');add(data);add('\nendobj\n')}
    add('%PDF-1.4\n');
    obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
    obj(2,'<< /Type /Pages /Kids ['+canvases.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] /Count '+canvases.length+' >>');
    for(let i=0;i<canvases.length;i++){
      const canvas=canvases[i],id=3+i*3,jpeg=canvas.jpeg||new Uint8Array(await (await canvasBlob(canvas,'image/jpeg',.96)).arrayBuffer());
      obj(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R >>');
      offsets[id+1]=n;add((id+1)+' 0 obj\n<< /Type /XObject /Subtype /Image /Width '+canvas.width+' /Height '+canvas.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>\nstream\n');add(jpeg);add('\nendstream\nendobj\n');
      const stream='q\n612 0 0 792 0 0 cm\n/Im0 Do\nQ\n';
      obj(id+2,'<< /Length '+encoder.encode(stream).length+' >>\nstream\n'+stream+'endstream');
    }
    const count=3+canvases.length*3,xref=n;
    add('xref\n0 '+count+'\n0000000000 65535 f \n');
    for(let i=1;i<count;i++)add(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
    add('trailer\n<< /Size '+count+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return new Blob(parts,{type:'application/pdf'});
  }
  async function createPNG(canvases){
    if(canvases.length===1)return canvasBlob(canvases[0],'image/png');
    const combined=document.createElement('canvas');
    const scale=Math.min(1,Math.sqrt(16000000/(2550*3300*canvases.length)),16000/(3300*canvases.length));
    combined.width=Math.floor(2550*scale);const pageHeight=Math.floor(3300*scale);combined.height=pageHeight*canvases.length;
    const ctx=combined.getContext('2d');if(!ctx)throw Error('Use PDF for this long invoice.');
    canvases.forEach((c,i)=>ctx.drawImage(c,0,i*pageHeight,combined.width,pageHeight));
    return canvasBlob(combined,'image/png');
  }
  function toBase64(blob){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(blob);
    });
  }
  // iPhone Safari normally downloads images to Files instead of Photos.
  // Create the PNG first, then require a fresh tap for the iOS share sheet.
  // The same image stays visible for the long-press Save Image fallback.
  function showIphoneImageSave(blob,filename,shareMode=false,copyRequested=false){
    const id='steelRockImageSave';
    const old=document.getElementById(id);
    if(old){if(old.open)old.close();old.remove()}
    if(!document.getElementById('steelRockImageSaveStyle')){
      const style=document.createElement('style');
      style.id='steelRockImageSaveStyle';
      style.textContent=`
        #steelRockImageSave{box-sizing:border-box;border:0;border-radius:15px;
          width:min(96vw,650px);max-width:96vw;max-height:92vh;max-height:92dvh;
          margin:auto;padding:15px;background:#f3f4f6;color:#171717;
          box-shadow:0 14px 55px #0005;overflow:auto}
        #steelRockImageSave::backdrop{background:#0a0d12bb}
        #steelRockImageSave h2{margin:0 0 5px;font-size:20px}
        #steelRockImageSave p{margin:6px 0 11px;line-height:1.45;font-size:13px}
        #steelRockImageSave img{width:100%;height:auto;max-height:58vh;max-height:58dvh;
          display:block;object-fit:contain;background:white;border:1px solid #c9cdd3;
          -webkit-touch-callout:default;user-select:auto}
        #steelRockImageSave .img-actions{display:grid;grid-template-columns:1fr 1fr;
          gap:8px;margin:12px 0 8px}
        #steelRockImageSave button,#steelRockImageSave a{
          box-sizing:border-box;display:flex;justify-content:center;align-items:center;
          min-height:44px;padding:9px 8px;border-radius:9px;font-size:13px;
          font-weight:700;text-decoration:none;text-align:center;cursor:pointer;
          background:#fff;color:#171717;border:1px solid #bcc2cb}
        #steelRockImageSave .save-photo{grid-column:1/-1;background:#16191e;
          border-color:#16191e;color:#fff}
        #steelRockImageSave .image-help{font-size:12px;color:#4b5563}
        #steelRockImageSave [hidden]{display:none!important}
      `;
    document.head.append(style);
    }
    const url=URL.createObjectURL(blob);
    const file=new File([blob],filename,{type:'image/png'});
    const dialog=document.createElement('dialog');dialog.id=id;
    dialog.innerHTML=`
      <h2>Save invoice image</h2>
      <p>Choose <b>Save Image</b> in the iPhone share sheet to add this invoice to Photos.</p>
      <img alt="Full invoice PNG preview. Touch and hold to save this image." />
      <div class="img-actions">
        <button type="button" class="save-photo">Share / Save to Photos</button>
        <a class="open-photo" target="_blank" rel="noopener">Open full image</a>
        <a class="download-photo" download>Save PNG to Files</a>
        <button type="button" class="close-photo">Close preview</button>
      </div>
      <p class="image-help">If Save Image is missing from the share sheet,
      touch and hold the image above and choose Save to Photos / Save Image.
      You can also open the full image first.</p>`;
    dialog.querySelector('img').src=url;
    const open=dialog.querySelector('.open-photo');
    open.href=url;
    const download=dialog.querySelector('.download-photo');
    download.href=url;download.download=filename;
    const share=dialog.querySelector('.save-photo');
    if(shareMode){dialog.querySelector('h2').textContent='Share invoice image';dialog.querySelector('p').textContent=copyRequested?'A PNG download has been requested. Share the same invoice using your phone’s share menu.':'Share the full PNG invoice using your phone’s share menu. Use Save PNG to Files if the automatic save was unavailable.';share.textContent='Share Image';dialog.querySelector('.image-help').textContent=copyRequested?'Check Downloads or Files for your copy. Choose Messages, email, or another sharing app.':'Choose Messages, email, or another available sharing app.';}
    let supported=false;
    try{supported=typeof navigator.share==='function'&&(typeof navigator.canShare!=='function'||navigator.canShare({files:[file]}))}catch(error){console.warn('Native file sharing unavailable',error)}
    if(!supported){
      share.hidden=true;
      dialog.querySelector('p').textContent=shareMode?'This browser cannot share files directly. Save the PNG and attach it to your message or email.':'Touch and hold the invoice image to save it to Photos, or open the full image.';
    }else{
      share.onclick=()=>{
        // Immediate call from the tap, avoiding expired iOS user activation.
        try{
          navigator.share({files:[file],title:'Field Invoice Pro'}).then(
            ()=>dialog.close(),
            error=>{
              if(error?.name!=='AbortError'){
                console.error('iPhone image sharing failed',error);
                dialog.querySelector('.image-help').textContent=
                  shareMode?'Sharing was unavailable. Save the PNG and attach it manually.':'Sharing was unavailable. Touch and hold the image, then choose Save to Photos.';
              }
            }
          );
        }catch(error){
          console.error('Could not open iPhone image sharing',error);
          dialog.querySelector('.image-help').textContent=
            shareMode?'Save the PNG and attach it manually.':'Open the full image or touch and hold it to save to Photos.';
        }
      };
    }
    dialog.querySelector('.close-photo').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>{
      dialog.remove();
      setTimeout(()=>URL.revokeObjectURL(url),120000);
    },{once:true});
    document.body.append(dialog);
    window.SteelRockShowDialog(dialog);
  }
  function isIphoneBrowser(){
    return /iPad|iPhone|iPod/.test(navigator.userAgent)||
      (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  }
  async function saveFile(blob,filename){
    const cap=window.Capacitor;
    if(window.InvoiceAndroid&&typeof window.InvoiceAndroid.saveInvoiceFile==='function'){
      window.InvoiceAndroid.saveInvoiceFile(await toBase64(blob),filename,blob.type);return;
    }
    if(cap?.isNativePlatform?.()===true&&typeof cap.nativePromise==='function'){
      const file=await cap.nativePromise('Filesystem','writeFile',{path:filename,data:await toBase64(blob),directory:'CACHE'});
      await cap.nativePromise('Share','share',{title:filename,files:[file.uri],dialogTitle:'Save invoice'});
      return;
    }
    if(blob.type==='image/png'&&isIphoneBrowser()){
      showIphoneImageSave(blob,filename);
      return;
    }
    requestDownload(blob,filename);
    toast('Invoice file prepared: '+filename);
  }
  function requestDownload(blob,filename){
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  async function saveAndShareImage(blob,filename){
    const cap=window.Capacitor;
    if(cap?.isNativePlatform?.()===true&&typeof cap.nativePromise==='function'){
      const data=await toBase64(blob);
      try{
        await cap.nativePromise('Filesystem','writeFile',{path:filename,data,directory:'DOCUMENTS'});
      }catch(error){console.warn('Automatic Documents save unavailable',error)}
      // Use a cache file for the share sheet while retaining the Documents copy.
      const file=await cap.nativePromise('Filesystem','writeFile',{path:filename,data,directory:'CACHE'});
      toast('Invoice prepared for sharing. Choose Save to Files or your preferred share destination.');
      await cap.nativePromise('Share','share',{title:filename,files:[file.uri],dialogTitle:'Share invoice'});
      return;
    }
    let copyRequested=false;
    try{
      if(window.InvoiceAndroid&&typeof window.InvoiceAndroid.saveInvoiceFile==='function'){
        const result=window.InvoiceAndroid.saveInvoiceFile(await toBase64(blob),filename,blob.type);
        if(result===false)throw Error('Device rejected the save.');
      }else requestDownload(blob,filename);
      copyRequested=true;
    }catch(error){console.warn('Automatic image save unavailable',error)}
    showIphoneImageSave(blob,filename,true,copyRequested);
  }
  let previewing=false;
  async function previewInvoice(){
    if(previewing||exporting)return;
    const button=document.querySelector('#preview-invoice');
    const dock=document.querySelector('#dockPreview');
    previewing=true;
    const buttons=[button,dock].filter(Boolean);
    const urls=[];
    let dialog=null;
    buttons.forEach(b=>{b.disabled=true;b.textContent='Loading…'});
    try{
      calc();
      const snapshot=JSON.parse(JSON.stringify(current));
      const pages=await renderPages(snapshot);
      if(!document.getElementById('invoicePreviewStyle')){
        const style=document.createElement('style');style.id='invoicePreviewStyle';
        style.textContent=`
          #invoicePreview{box-sizing:border-box;width:min(96vw,920px);max-width:96vw;max-height:94vh;max-height:94dvh;padding:0;border:0;border-radius:12px;overflow:auto;background:#e8ebef;color:#171717;margin:auto}
          #invoicePreview::backdrop{background:#000a}
          #invoicePreview .preview-header{position:sticky;top:0;z-index:2;background:#fff;padding:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid #cbd0d5}
          #invoicePreview .preview-header h2{font-size:17px;margin:0}
          #invoicePreview .preview-header p{font-size:12px;margin:4px 0 0}
          #invoicePreview .preview-pages{padding:10px;display:grid;gap:14px}
          #invoicePreview figure{margin:0;min-width:0}
          #invoicePreview img{display:block;width:100%;height:auto;background:#fff;box-shadow:0 2px 8px #0002;touch-action:pan-x pan-y pinch-zoom}
          #invoicePreview figcaption{text-align:center;font-size:12px;padding:5px}
          @media print{#invoicePreview{display:none!important}}
        `;
        document.head.append(style);
      }
      document.getElementById('invoicePreview')?.remove();
      dialog=document.createElement('dialog');dialog.id='invoicePreview';
      dialog.setAttribute('aria-label','Invoice preview');
      dialog.innerHTML='<div class="preview-header"><div><h2>Invoice preview</h2><p class="preview-caption"></p></div><button type="button" class="preview-close">Close</button></div><div class="preview-pages"></div>';
      dialog.querySelector('.preview-caption').textContent='Invoice '+snapshot.number+' · '+pages.length+' page'+(pages.length===1?'':'s');
      for(let i=0;i<pages.length;i++){
        const url=URL.createObjectURL(await canvasBlob(pages[i],'image/jpeg',.94));urls.push(url);
        const figure=document.createElement('figure'),image=document.createElement('img'),caption=document.createElement('figcaption');
        image.src=url;image.alt='Invoice '+snapshot.number+', page '+(i+1);caption.textContent='Page '+(i+1)+' of '+pages.length;
        figure.append(image,caption);dialog.querySelector('.preview-pages').append(figure);
      }
      dialog.querySelector('.preview-close').onclick=()=>dialog.close();
      dialog.addEventListener('close',()=>{urls.forEach(u=>URL.revokeObjectURL(u));dialog.remove()},{once:true});
      document.body.append(dialog);window.SteelRockShowDialog(dialog);
    }catch(error){urls.forEach(u=>URL.revokeObjectURL(u));dialog?.remove();console.error(error);alert(error?.message||'Could not preview invoice.');}
    finally{previewing=false;buttons.forEach(b=>{b.disabled=false;b.textContent='Preview'})}
  }
  let exporting=false;
  async function exportInvoice(format,shareMode=false){
    if(exporting||previewing)return;
    exporting=true;
    const buttons=['#save-pdf','#save-image','#share-image','#dockPdf','#dockImage','#dockShareImage'].map(id=>document.querySelector(id)).filter(Boolean);
    buttons.forEach(b=>b.disabled=true);
    try{
      calc();
      const snapshot=JSON.parse(JSON.stringify(current));
      const filename='Invoice-'+(String(snapshot.number||'draft').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,80)||'draft')+'.'+format;
      const canvases=await renderPages(snapshot);
      const blob=format==='pdf'?await createPDF(canvases):await createPNG(canvases);
      if(shareMode)await saveAndShareImage(blob,filename);
      else await saveFile(blob,filename);
    }catch(e){console.error(e);alert(e?.message||'Unable to export this invoice. Please try again.')}
    finally{exporting=false;buttons.forEach(b=>b.disabled=false)}
  }
  // Compress pages one invoice at a time to avoid holding many 300-DPI canvases in memory.
  async function saveSelectedPDF(invoices,onProgress=()=>{}){
    if(exporting||previewing)throw Error('An invoice export is already in progress.');
    if(!Array.isArray(invoices)||!invoices.length)throw Error('Select at least one invoice.');
    exporting=true;
    try{
      const encoded=[];
      for(let i=0;i<invoices.length;i++){
        const invoice=JSON.parse(JSON.stringify(invoices[i]));
        if(!Array.isArray(invoice.rows)||!invoice.number)throw Error('Invalid invoice in selection.');
        onProgress(i+1,invoices.length);
        const pages=await renderPages(invoice);
        for(const page of pages){
          encoded.push({width:page.width,height:page.height,jpeg:new Uint8Array(await (await canvasBlob(page,'image/jpeg',.96)).arrayBuffer())});
          page.width=0;page.height=0;
        }
      }
      const blob=await createPDF(encoded);
      const filename='Field-Invoice-Pro-'+localTicketDate()+'-'+invoices.length+'-tickets.pdf';
      await saveFile(blob,filename);
      return {count:invoices.length,pages:encoded.length,filename};
    }finally{exporting=false}
  }
  window.SteelRockInvoiceExport={saveSelectedPDF};
  if(isIphoneBrowser())document.querySelector('#save-image').textContent='Save Image / Photos';
  document.querySelector('#save-pdf').onclick=()=>exportInvoice('pdf');
  document.querySelector('#save-image').onclick=()=>exportInvoice('png');
  const shareButton=document.querySelector('#share-image');if(shareButton)shareButton.onclick=()=>exportInvoice('png',true);
  document.querySelector('#preview-invoice').onclick=previewInvoice;
})();
