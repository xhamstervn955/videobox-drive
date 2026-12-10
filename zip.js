/* ZIP reader: ordinary single-disk ZIP, stored or deflate, no encryption/ZIP64. */
window.readVideoZip=async function(file,accept,max){
 const tail=await file.slice(Math.max(0,file.size-65557)).arrayBuffer(),t=new DataView(tail);let e=-1;
 for(let i=t.byteLength-22;i>=0;i--)if(t.getUint32(i,true)===0x06054b50&&i+22+t.getUint16(i+20,true)===t.byteLength){e=i;break;}
 if(e<0||t.getUint16(e+4,true)||t.getUint16(e+6,true))throw Error('ZIP không hợp lệ hoặc nhiều phần');
 const count=t.getUint16(e+10,true),size=t.getUint32(e+12,true),start=t.getUint32(e+16,true);
 if(count===65535||count>3000||size>8*1024*1024||start+size>file.size)throw Error('ZIP quá phức tạp hoặc ZIP64');
 const a=new DataView(await file.slice(start,start+size).arrayBuffer()), entries=[];let p=0;
 for(let i=0;i<count;i++){
  if(p+46>a.byteLength||a.getUint32(p,true)!==0x02014b50)throw Error('Danh mục ZIP bị lỗi');
  const flags=a.getUint16(p+8,true),method=a.getUint16(p+10,true),compressed=a.getUint32(p+20,true),length=a.getUint32(p+24,true),nl=a.getUint16(p+28,true),xl=a.getUint16(p+30,true),cl=a.getUint16(p+32,true),off=a.getUint32(p+42,true),crc=a.getUint32(p+16,true);
  if(p+46+nl+xl+cl>a.byteLength)throw Error('Tên ZIP lỗi');
  const path=new TextDecoder().decode(new Uint8Array(a.buffer,p+46,nl));p+=46+nl+xl+cl;
  const name=path.split(/[\\/]/).pop();if(!name||path.startsWith('__MACOSX/')||!accept(name))continue;
  if(flags&1||![0,8].includes(method)||length>max||!length||compressed>max+65536)throw Error('Không hỗ trợ video mã hóa, nén đặc biệt hoặc quá giới hạn ZIP: '+name);
  entries.push({name, async extract(){
   const h=new DataView(await file.slice(off,off+30).arrayBuffer());if(h.byteLength!==30||h.getUint32(0,true)!==0x04034b50)throw Error('Header ZIP lỗi');
   const begin=off+30+h.getUint16(26,true)+h.getUint16(28,true);if(begin+compressed>start)throw Error('Dữ liệu ZIP lỗi');
   let stream=file.slice(begin,begin+compressed).stream();if(method===8){if(typeof DecompressionStream==='undefined')throw Error('Trình duyệt không hỗ trợ giải nén');stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));}
   const reader=stream.getReader(),chunks=[];let total=0,c=0xffffffff;
   const table=window.zipCrcTable??=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
   while(true){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>length||total>max){await reader.cancel();throw Error('ZIP vượt giới hạn');}for(const b of value)c=table[(c^b)&255]^(c>>>8);chunks.push(value);}
   if(total!==length||((c^0xffffffff)>>>0)!==crc)throw Error('Video trong ZIP bị lỗi: '+name);return new Blob(chunks);
  }});
 }
 if(!entries.length)throw Error('ZIP không chứa video hỗ trợ');return entries;
};
