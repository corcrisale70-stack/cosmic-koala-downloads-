// Bella encrypted update relay: run in a healthy build chat's tool-orchestration JavaScript.
// It stages encrypted artifacts only. Never publishes main, signs, rebuilds, or handles credentials.
// The build host must have already verified the signed target and all supported base reconstructions.
// Configure stageBellaRelease below with the approved, already-encoded channel directory.
// GitHub objects/branches in this repository are PUBLIC: only approved ciphertext goes here.

async function relayEncryptedEntry(entry, readChunk, writeBlob, readBlob, chunkSize=32768) {
  if (!entry || !/^(?:[a-f0-9]{64}\.part|coach\.bella\.rogpreview\.index)$/.test(entry.name)) throw Error("Refusing non-Bella feed path");
  if (!Number.isSafeInteger(entry.bytes) || entry.bytes < 1 || entry.bytes > 1048576 || !/^[0-9a-f]{40}$/.test(entry.gitBlobSha)) throw Error("Invalid input length or Git blob digest");
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1 || chunkSize > 65536) throw Error("Invalid chunk size");
  let chunks=[];
  for(let offset=0;offset<entry.bytes;offset+=chunkSize){
    const length=Math.min(chunkSize,entry.bytes-offset);
    const chunk=await readChunk(entry.name,offset,length);
    if(typeof chunk!=="string"||chunk.length!==length||!/^[A-Za-z0-9+/=\r\n]+$/.test(chunk)) throw Error("Missing, truncated or invalid encrypted chunk");
    chunks.push(chunk);
  }
  const content=chunks.join("");
  if(content.length!==entry.bytes) throw Error("Incorrect assembled size");
  const sha=await writeBlob(content);
  if(sha!==entry.gitBlobSha) throw Error("Git blob hash mismatch; refusing staging");
  const back=await readBlob(sha);
  if(back!==content) throw Error("Remote readback mismatch");
  return {path:"bella-preview-v1/"+entry.name,mode:"100644",type:"blob",sha};
}

async function stageBellaRelease({channelDir,build,targetSha256,supportedBases,stageSuffix,verificationConfirmed}) {
  const repo="corcrisale70-stack/cosmic-koala-downloads-";
  if(!verificationConfirmed||!Number.isSafeInteger(build)||build<1||
     !/^[a-f0-9]{64}$/.test(targetSha256)||!Array.isArray(supportedBases)||!supportedBases.length||
     supportedBases.some(x=>!Number.isSafeInteger(x)||x<1||x>=build)||
     !/^[a-z0-9-]{1,48}$/.test(stageSuffix)||
     typeof channelDir!=="string"||!channelDir.startsWith("/")||!channelDir.endsWith("/bella-preview-v1")) {
    throw Error("Require verified target, supported bases, a unique stage suffix, and the isolated encrypted channel directory");
  }
  function unpack(result){
    if(result.isError||!result.structuredContent||result.structuredContent.error)throw Error("Connector error");
    return result.structuredContent;
  }
  const quote=s=>"'"+String(s).replace(/'/g,"'\\''")+"'";
  async function python(program,args){
    const r=await tools.exec_command({cmd:"python3 -c "+quote(program)+" "+args.map(quote).join(" "),max_output_tokens:35000,yield_time_ms:10000});
    if(r.exit_code!==0||r.session_id||typeof r.output!=="string")throw Error("Build host unavailable or command incomplete");
    return r.output;
  }
  const manifest=JSON.parse(await python(String.raw`import sys,pathlib,re,json,hashlib
p=pathlib.Path(sys.argv[1])
if not p.is_dir() or p.is_symlink(): raise SystemExit("invalid channel directory")
out=[]
for f in sorted(p.iterdir()):
 if not re.fullmatch(r"[a-f0-9]{64}\\.part|coach\\.bella\\.rogpreview\\.index",f.name): raise SystemExit("unexpected channel file")
 if not f.is_file() or f.is_symlink() or f.stat().st_size>1048576: raise SystemExit("invalid channel file")
 b=f.read_bytes()
 out.append({"name":f.name,"bytes":len(b),"gitBlobSha":hashlib.sha1(("blob "+str(len(b))+"\\0").encode()+b).hexdigest()})
print(json.dumps(out,separators=(",",":")))`,[channelDir]));
  if(!Array.isArray(manifest)||manifest.length<2||manifest.length>1024||
     manifest.filter(x=>x.name==="coach.bella.rogpreview.index").length!==1)throw Error("Incomplete encrypted feed");
  const api="https://api.github.com/repos/"+repo;
  async function get(path){return JSON.parse(unpack(await tools.mcp__codex_apps__github_fetch({url:api+path})).content)}
  const main=(await get("/git/ref/heads/main")).object.sha;
  const base=await get("/git/commits/"+main);
  const staged=[];
  for(const entry of manifest){
    const res=await relayEncryptedEntry(entry,
      async(name,offset,length)=>await python(String.raw`import sys,pathlib,re
p=pathlib.Path(sys.argv[1]); n=sys.argv[2]
if not re.fullmatch(r"[a-f0-9]{64}\\.part|coach\\.bella\\.rogpreview\\.index",n): raise SystemExit(2)
f=p/n
if f.is_symlink() or not f.is_file(): raise SystemExit(2)
with f.open("rb") as s:
 s.seek(int(sys.argv[3])); b=s.read(int(sys.argv[4]))
sys.stdout.write(b.decode("ascii"))`,[channelDir,name,String(offset),String(length)]),
      async content=>unpack(await tools.mcp__codex_apps__github_create_blob({repository_full_name:repo,encoding:"utf-8",content})).sha,
      async sha=>unpack(await tools.mcp__codex_apps__github_fetch_blob({repository_full_name:repo,blob_sha:sha})).content
    );
    staged.push(res);
  }
  // All blobs have been read back and their local Git hashes match; no live ref has moved.
  const tree=unpack(await tools.mcp__codex_apps__github_create_tree({repository_full_name:repo,base_tree_sha:base.tree.sha,tree_elements:staged})).sha;
  const [before,after]=await Promise.all([get("/git/trees/"+base.tree.sha+"?recursive=1"),get("/git/trees/"+tree+"?recursive=1")]);
  if(before.truncated||after.truncated)throw Error("Cannot verify complete trees");
  const old=new Map(before.tree.filter(x=>x.type==="blob").map(x=>[x.path,x.sha]));
  const next=new Map(after.tree.filter(x=>x.type==="blob").map(x=>[x.path,x.sha]));
  const planned=new Map(staged.map(x=>[x.path,x.sha]));
  if([...planned].some(([p,s])=>next.get(p)!==s))throw Error("Staged tree bytes differ");
  for(const p of new Set([...old.keys(),...next.keys()])) {
    if(old.get(p)!==next.get(p)&&(!planned.has(p)||planned.get(p)!==next.get(p)))throw Error("Unexpected other-path modification");
  }
  const branch="bella-stage-"+build+"-"+stageSuffix;
  const commit=unpack(await tools.mcp__codex_apps__github_create_commit({repository_full_name:repo,parent_sha:main,tree_sha:tree,message:"Stage verified encrypted Bella Preview payload, build "+build+"; no live publication"})).sha;
  unpack(await tools.mcp__codex_apps__github_create_branch({repository_full_name:repo,branch_name:branch,sha:main}));
  const updated=unpack(await tools.mcp__codex_apps__github_update_ref({repository_full_name:repo,branch_name:branch,sha:commit,expected_sha:main,force:false}));
  if(!updated.success||(await get("/git/ref/heads/"+branch)).object.sha!==commit)throw Error("Could not verify staged branch");
  return {branch,commit,baseMain:main,build,targetSha256,supportedBases,parts:staged.length-1,index:true,livePublished:false};
}

// Invoke only from a working build conversation, after local verification:
// const result=await stageBellaRelease({channelDir:"/absolute/verified/bella-preview-v1",build:161,targetSha256:VERIFIED_SIGNED_SHA256,supportedBases:VERIFIED_BASE_CODES,stageSuffix:"unique-identifier",verificationConfirmed:true}); text(result);
// A separate release review must validate the staged branch against the signed target and recent main, then atomically publish only approved Bella paths.
