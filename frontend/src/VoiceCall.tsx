import {useCallback,useEffect,useRef,useState} from 'react'
import './VoiceCall.css'
import {Phone,PhoneOff,Mic,MicOff,Radio,ShieldAlert,Users,ShieldCheck} from 'lucide-react'

const API=(import.meta.env.VITE_API_BASE_URL||'http://127.0.0.1:8001').replace(/\/$/,'')
const WS=API.replace(/^http/,'ws')+'/api/v1/call/ws'
const ICE={iceServers:[{urls:'stun:stun.l.google.com:19302'}]}
const b64=async(blob:Blob)=>{const bytes=new Uint8Array(await blob.arrayBuffer());let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(s)}
export default function VoiceCall(){
 const [name,setName]=useState(''),[uid,setUid]=useState(''),[code,setCode]=useState(''),[admin,setAdmin]=useState('')
 const [online,setOnline]=useState(false),[isAdmin,setIsAdmin]=useState(false),[users,setUsers]=useState<any[]>([]),[target,setTarget]=useState('')
 const [incoming,setIncoming]=useState<any>(null),[consent,setConsent]=useState<any>(null),[callId,setCallId]=useState(''),[state,setState]=useState('idle'),[muted,setMuted]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<any>(null),[monitoring,setMonitoring]=useState(false),[vault,setVault]=useState<any[]>([])
 const ws=useRef<WebSocket|null>(null),adminFlag=useRef(false),monitoringRef=useRef(false),pc=useRef<RTCPeerConnection|null>(null),local=useRef<MediaStream|null>(null),combined=useRef<MediaStream|null>(null),remote=useRef<MediaStream|null>(null),fullRecorder=useRef<MediaRecorder|null>(null),recordingSent=useRef(false),fullParts=useRef<Blob[]>([]),windowRecorder=useRef<MediaRecorder|null>(null),windowTimer=useRef<any>(null),call=useRef(''),adminCode=useRef(''),recordingToken=useRef('')
 const send=useCallback((x:any)=>{if(ws.current?.readyState===WebSocket.OPEN)ws.current.send(JSON.stringify(x))},[])
 const stopMedia=useCallback(()=>{if(windowTimer.current)clearInterval(windowTimer.current);windowTimer.current=null;try{windowRecorder.current?.stop()}catch{};try{fullRecorder.current?.stop()}catch{};pc.current?.close();pc.current=null;local.current?.getTracks().forEach(t=>t.stop());remote.current?.getTracks().forEach(t=>t.stop());local.current=null;remote.current=null;combined.current=null},[])
 const finishRecording=useCallback(async()=>{const rec=fullRecorder.current;if(rec&&rec.state!=='inactive'){await new Promise<void>(resolve=>{rec.addEventListener('stop',()=>resolve(),{once:true});rec.stop()})}const blob=new Blob(fullParts.current,{type:rec?.mimeType||'audio/webm'});if(blob.size&&call.current&&!recordingSent.current&&!adminFlag.current&&recordingToken.current){recordingSent.current=true;const response=await fetch(API+'/api/v1/call/recording/'+encodeURIComponent(call.current),{method:'POST',headers:{'Content-Type':blob.type||'audio/webm','X-Recording-Token':recordingToken.current},body:blob});if(!response.ok){recordingSent.current=false;const data=await response.json().catch(()=>({}));setError(data.detail||'Recording upload failed; keep the call open and retry.')}else recordingToken.current=''}},[send])
 const cleanup=useCallback(()=>{stopMedia();call.current='';setIncoming(null);setConsent(null);setState('idle');setCallId('')},[stopMedia])
 useEffect(()=>()=>{cleanup();ws.current?.close()},[cleanup])
 async function goOnline(){
  setError('');adminCode.current=admin;const s=new WebSocket(WS);ws.current=s
  s.onopen=()=>s.send(JSON.stringify({type:'register',name,user_id:uid,access_code:code,admin_code:admin}))
  s.onmessage=async e=>{const m=JSON.parse(e.data)
   if(m.type==='registered'){setOnline(true);setIsAdmin(m.is_admin);adminFlag.current=Boolean(m.is_admin);setMonitoring(Boolean(m.monitoring_enabled));monitoringRef.current=Boolean(m.monitoring_enabled)}
   if(m.type==='presence'){setUsers(m.users||[]);if(!target&&m.users?.length)setTarget(m.users.find((u:any)=>u.user_id!==uid)?.user_id||'')}
   if(m.type==='incoming_call'){setIncoming(m);setCallId(m.call_id);setState('incoming')}
   if(m.type==='consent_required'){setConsent(m);setState('consent')}
   if(m.type==='call_active'){setCallId(m.call_id);call.current=m.call_id;if(m.recording_token)recordingToken.current=m.recording_token;setState('active');void startPeer(adminFlag.current).catch((x:any)=>setError(x.message||'Could not start WebRTC.'))}
   if(m.type==='offer'){await ensurePeer();await pc.current!.setRemoteDescription(m.payload);const answer=await pc.current!.createAnswer();await pc.current!.setLocalDescription(answer);send({type:'answer',call_id:m.call_id,payload:pc.current!.localDescription})}
   if(m.type==='answer'){await pc.current?.setRemoteDescription(m.payload)}
   if(m.type==='ice_candidate'&&m.payload)try{await pc.current?.addIceCandidate(m.payload)}catch{}
   if(m.type==='monitoring_changed'){setMonitoring(m.enabled);monitoringRef.current=Boolean(m.enabled);if(!m.enabled){try{windowRecorder.current?.stop()}catch{};if(windowTimer.current)clearTimeout(windowTimer.current);windowTimer.current=null}else if(combined.current){startWindowRecorder('audio/webm;codecs=opus')}}
   if(m.type==='analysis'){setResult(m)}
   if(m.type==='analysis_error'||m.type==='error')setError(m.message)
   if(m.type==='recording_saved')setError('Recording and call report saved to Call Vault.')
   if(m.type==='peer_disconnected'){setError('The other participant disconnected.');await finishRecording();cleanup()}
   if(m.type==='call_ended'){if(m.reason==='consent_declined')setError('The participant declined. Recording and AI analysis were not started.');await finishRecording();cleanup()}
  }
  s.onerror=()=>setError('Cannot connect to the signalling server.')
  s.onclose=()=>{setOnline(false);setUsers([]);cleanup()}
 }
 async function ensurePeer(){
  if(pc.current)return
  const p=new RTCPeerConnection(ICE);pc.current=p
  p.onicecandidate=e=>{if(e.candidate)send({type:'ice_candidate',call_id:call.current,payload:e.candidate})}
  p.ontrack=e=>{remote.current=e.streams[0];void prepareRecorder()}
  if(local.current)for(const track of local.current.getTracks())p.addTrack(track,local.current)
 }
 async function prepareRecorder(){
  if(!local.current||!remote.current||fullRecorder.current)return
  const tracks=[...local.current.getAudioTracks(),...remote.current.getAudioTracks()]
  combined.current=new MediaStream(tracks)
  const mime=MediaRecorder.isTypeSupported('audio/webm;codecs=opus')?'audio/webm;codecs=opus':'audio/webm'
  const full=new MediaRecorder(combined.current,{mimeType:mime});recordingSent.current=false;fullParts.current=[];full.ondataavailable=e=>{if(e.data.size)fullParts.current.push(e.data)};full.start();fullRecorder.current=full
  if(monitoringRef.current)startWindowRecorder(mime)
 }
 function startWindowRecorder(mime:string){
  if(!combined.current||!monitoringRef.current||windowTimer.current)return
  const rotate=()=>{if(!combined.current||!monitoring)return;const r=new MediaRecorder(combined.current,{mimeType:mime});windowRecorder.current=r;const chunks:Blob[]=[];r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};r.onstop=async()=>{const blob=new Blob(chunks,{type:mime});if(blob.size&&call.current&&monitoringRef.current)send({type:'analysis_window',call_id:call.current,audio:await b64(blob)})};r.start();windowTimer.current=setTimeout(()=>{if(r.state==='recording')r.stop();windowTimer.current=null;rotate()},12000)}
  rotate()
 }
 async function startPeer(offerer:boolean){
  const media=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
  local.current=media;await ensurePeer()
  if(offerer){const offer=await pc.current!.createOffer();await pc.current!.setLocalDescription(offer);send({type:'offer',call_id:call.current,payload:pc.current!.localDescription})}
 }
 async function dial(){setError('');try{const r=await fetch(API+'/api/v1/call/outbound',{method:'POST',headers:{'Content-Type':'application/json','X-Call-Admin-Code':adminCode.current},body:JSON.stringify({target_user_id:target,caller_name:name||'VaniShield user'})});const d=await r.json();if(!r.ok)throw Error(d.detail);setCallId(d.call_id);setState('ringing')}catch(e:any){setError(e.message||'Dial failed')}}
 function accept(){if(!incoming)return;send({type:'accept_call',call_id:incoming.call_id})}
 function consentChoice(yes:boolean){if(!consent)return;send({type:'consent_response',call_id:consent.call_id,consent:yes});if(!yes){setConsent(null);setState('idle');setError('You declined call recording and AI analysis. Neither will run.')}else{setConsent(null);setState('connecting')}}
 async function hangup(){const cid=call.current||callId;await finishRecording();send({type:'hangup',call_id:cid});cleanup()}
 async function toggleMonitoring(next:boolean){try{const r=await fetch(API+'/api/v1/call/monitoring',{method:'PUT',headers:{'Content-Type':'application/json','X-Call-Admin-Code':adminCode.current},body:JSON.stringify({enabled:next})});const d=await r.json();if(!r.ok)throw Error(d.detail);setMonitoring(d.monitoring_enabled);monitoringRef.current=Boolean(d.monitoring_enabled)}catch(e:any){setError(e.message||'Could not change monitoring setting')}}
 async function loadVault(){try{const r=await fetch(API+'/api/v1/call/vault',{headers:{'X-Call-Admin-Code':adminCode.current}});const d=await r.json();if(!r.ok)throw Error(d.detail);setVault(d.calls||[])}catch(e:any){setError(e.message||'Call Vault unavailable')}}
 async function openRecording(id:string){const r=await fetch(API+'/api/v1/call/vault/'+id+'/recording',{headers:{'X-Call-Admin-Code':adminCode.current}});const d=await r.json();if(!r.ok){setError(d.detail||'Recording unavailable');return}window.open(d.signed_url,'_blank','noopener,noreferrer')}
 return <div className="voice-call-page mx-auto max-w-4xl space-y-5"><header><p className="text-xs tracking-widest text-violet-300">PEER-TO-PEER WEBRTC</p><h1 className="text-2xl font-bold">VaniShield Voice</h1><p className="text-sm text-slate-400">Browser-to-browser audio · backend signalling only</p></header>
 {!online?<section className="panel grid gap-3 p-5 sm:grid-cols-2">{[[name,setName,'Display name'],[uid,setUid,'Unique user ID'],[code,setCode,'Shared access code'],[admin,setAdmin,'Admin code (optional)']].map(([v,set,l]:any)=><label className="text-xs text-slate-400" key={l}>{l}<input type={l.includes('code')?'password':'text'} className="mt-1 w-full rounded-lg bg-slate-900 p-3 text-sm" value={v} onChange={e=>set(e.target.value)}/></label>)}<button onClick={()=>void goOnline()} className="action-button primary-button sm:col-span-2"><Radio size={16}/> Go online</button></section>:<section className="panel space-y-4 p-5"><div className="flex flex-wrap justify-between gap-2"><span className="text-sm text-emerald-300">● Online · {name} ({uid})</span><span className="text-xs text-slate-400">{isAdmin?'Administrator':'Registered participant'}</span></div>
 {isAdmin&&<><div className="flex items-center justify-between rounded-lg bg-white/5 p-3"><div><p className="text-sm font-semibold">AI monitoring</p><p className="text-xs text-slate-500">Default OFF · only analyzes calls after receiver consent</p></div><button onClick={()=>void toggleMonitoring(!monitoring)} className={`rounded-lg px-4 py-2 text-xs ${monitoring?'bg-emerald-500/20 text-emerald-300':'bg-white/10 text-slate-300'}`}>{monitoring?'ON':'OFF'}</button></div><div className="flex flex-wrap gap-2"><select className="min-w-0 flex-1 rounded-lg bg-slate-900 p-3 text-sm" value={target} onChange={e=>setTarget(e.target.value)}><option value="">Choose online user</option>{users.filter(u=>u.user_id!==uid).map(u=><option value={u.user_id} key={u.user_id}>{u.name} · {u.user_id}</option>)}</select><button onClick={()=>void dial()} className="action-button primary-button"><Phone size={15}/> Call user</button></div><button onClick={()=>void loadVault()} className="action-button secondary-button"><ShieldCheck size={15}/> Refresh Call Vault</button></>}
 <p className="text-xs text-slate-400"><Users size={14} className="mr-2 inline"/>{users.length} online</p><div className="grid gap-2 sm:grid-cols-2">{users.map(u=><div className="rounded-lg bg-white/5 p-3 text-sm" key={u.user_id}>{u.name}<span className="ml-2 text-xs text-slate-500">{u.user_id}</span></div>)}</div>
 {incoming&&<div className="rounded-xl border border-violet-400/30 bg-violet-500/10 p-5 text-center"><Phone size={28} className="mx-auto animate-pulse"/><h2 className="mt-2 text-lg font-semibold">Incoming call</h2><p className="text-sm text-slate-300">{incoming.caller_name}</p><button onClick={accept} className="action-button primary-button mt-4"><Phone/> Answer</button></div>}
 {consent&&<div role="dialog" aria-modal="true" className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-5"><h2 className="font-semibold">Recording and AI analysis consent</h2><p className="mt-3 text-sm leading-relaxed text-slate-200">{consent.disclosure}</p><div className="mt-4 flex flex-wrap gap-3"><button onClick={()=>consentChoice(false)} className="action-button secondary-button">Decline</button><button onClick={()=>consentChoice(true)} className="action-button primary-button">I consent</button></div></div>}
 {state==='ringing'&&<p className="text-amber-300">Calling {target}…</p>}{state==='connecting'&&<p className="text-amber-300">Consent received. Establishing encrypted peer connection…</p>}
 {state==='active'&&<div className="rounded-xl bg-emerald-500/10 p-4"><p className="text-emerald-300"><Radio className="mr-2 inline"/>Peer call active</p><p className="mt-1 text-xs text-slate-400">Audio travels directly between browsers. Recording is active after consent.</p><div className="mt-3 flex gap-2"><button onClick={()=>{setMuted(x=>{const v=!x;local.current?.getAudioTracks().forEach(t=>t.enabled=!v);return v})}} className="action-button secondary-button">{muted?<MicOff/>:<Mic/>}{muted?'Unmute':'Mute'}</button><button onClick={()=>void hangup()} className="action-button primary-button"><PhoneOff/> Hang up</button></div></div>}
 {result&&<div className="rounded-xl bg-white/5 p-4"><p className="flex items-center gap-2 text-sm"><ShieldAlert size={16}/>Threat status: <b className="capitalize">{result.threat_analysis?.threat_level||'Unclear'}</b></p><p className="mt-2 text-xs text-slate-300">{result.transcript}</p><p className="mt-2 text-xs text-slate-400">{result.threat_analysis?.summary}</p></div>}
 {vault.length>0&&<div className="space-y-2"><h3 className="font-semibold">Call Vault</h3>{vault.map(v=><div key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/5 p-3 text-xs"><span>{v.created_at} · {v.call_status}</span>{v.recording_storage_path&&<button onClick={()=>void openRecording(v.id)} className="text-violet-300 underline">Open recording</button>}</div>)}</div>}
 </section>}
 {error&&<p role="status" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}<p className="text-xs text-slate-600">Recording and analysis are consent-gated. Declining disables both. AI monitoring starts OFF. No automatic AI speech is used.</p></div>
}
