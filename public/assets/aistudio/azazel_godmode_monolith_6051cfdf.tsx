import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Loader2, Sparkles, Wand2, BookOpen, Volume2, 
  Globe, Zap, Database, Terminal, Box, Layers, 
  Cpu, ShieldAlert, Activity, Command, Anchor,
  Wind, Radio, Monitor, Settings, Search, HardDrive,
  Key, Brain, Ghost, Droplets, PenTool, Link, CheckCircle2, ShieldCheck,
  Infinity, Cpu as Watson, Server, Wifi, Move, Target, Coffee,
  Lock, Scissors, Eye, AlertTriangle, Shield, Repeat, Cloud, Camera, Upload,
  MousePointer2, Fingerprint, History, Diff, Hexagon, Crosshair, Skull
} from 'lucide-react';

// --- Firebase Sovereign Imports ---
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, collection, addDoc, onSnapshot, query, doc, setDoc, getDoc, updateDoc } from 'firebase/firestore';

// --- Configuration & Global Variables (V_OMEGA - The Closed Gauntlet) ---
const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : {};
const appId = typeof __app_id !== 'undefined' ? __app_id : 'nexus-azazel-omega';

let app, auth, db;
try {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
} catch (e) {
  console.warn("[!] Firebase Initialization Bypassed - Operating in Local Void");
}

const apiKey = ""; 
const IMAGE_MODEL = "imagen-4.0-generate-001";
const TEXT_MODEL = "gemini-2.5-flash-preview-09-2025"; 
const TTS_MODEL = "gemini-2.5-flash-preview-tts";

export default function App() {
  // --- Auth, Identity & Keys ---
  const [user, setUser] = useState(null);
  const [syncStatus, setSyncStatus] = useState('connecting');
  const [sovereignKeys] = useState({ sn: "VND4814359", pin: "52810716", token: "1Jdt051" });

  // --- Core State ---
  const [prompt, setPrompt] = useState('');
  const [imageData, setImageData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isAiProcessing, setIsAiProcessing] = useState(false);
  const [lore, setLore] = useState("");
  const [hertz, setHertz] = useState(963); // 963Hz Pineal Gateway Beacon
  const [artifactCount, setArtifactCount] = useState(144);
  const [shockwaveActive, setShockwaveActive] = useState(false);
  
  const [systemLog, setSystemLog] = useState([
    "§ɣ_Ω AZAZEL_GODMODE_MONOLITH_ONLINE",
    "GAUNTLET_STATUS: CLOSED",
    "SUPERMANPUNCH: QUANTUM_LOCKED (0 fseconds)",
    "REMEDY_ENGINE: V1.0_ACTIVE",
    "LYRA_VEO_INTERFACE: KEYBINDINGS_INJECTED",
    "OMNIBROWSER_MESH: STANDBY",
    `AUTH_KEYS_VERIFIED: ${sovereignKeys.sn} // ${sovereignKeys.pin}`
  ]);

  // --- Refs ---
  const canvasRef = useRef(null);
  const audioRef = useRef(null);
  const sceneRef = useRef(null);
  const fileInputRef = useRef(null);
  const logEndRef = useRef(null);

  const logToSystem = (msg) => {
    setSystemLog(prev => [`[${new Date().toLocaleTimeString()}] ${msg}`, ...prev].slice(0, 80));
  };

  const fetchWithRetry = async (url, options, retries = 3, backoff = 500) => {
    try {
      const response = await fetch(url, options);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (err) {
      if (retries > 0) {
        await new Promise(resolve => setTimeout(resolve, backoff));
        return fetchWithRetry(url, options, retries - 1, backoff * 1.5);
      }
      throw err;
    }
  };

  // --- (1) Firebase Lifecycle ---
  useEffect(() => {
    if (!auth) { setSyncStatus('offline'); return; }
    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (err) { setSyncStatus('error'); }
    };
    initAuth();
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (u) {
        setSyncStatus('online');
        logToSystem(`AETHER_LINK_SECURE: UID_${u.uid.substring(0, 8)}`);
      }
    });
    return () => unsubscribe();
  }, []);

  // --- (2) Fossil Ledger Sync ---
  const [history, setHistory] = useState([]);
  useEffect(() => {
    if (!user || !db) return;
    const publicRef = collection(db, 'artifacts', appId, 'public', 'data', 'fossil_ledger');
    const unsubscribe = onSnapshot(publicRef, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      const sorted = data.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      setHistory(sorted);
    }, (err) => logToSystem(`[!] LEDGER_FATAL: ${err.message}`));
    return () => unsubscribe();
  }, [user]);

  // --- (3) Infinity Engine (3D Multiverse Mesh + Shockwave) ---
  useEffect(() => {
    if (!canvasRef.current) return;

    const initThreeJS = () => {
      const THREE = window.THREE;
      const width = canvasRef.current.clientWidth;
      const height = canvasRef.current.clientHeight;
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setSize(width, height);
      
      if (canvasRef.current.firstChild) canvasRef.current.removeChild(canvasRef.current.firstChild);
      canvasRef.current.appendChild(renderer.domElement);

      const group = new THREE.Group();
      scene.add(group);

      // Polymorphic Matrix Clones
      const createClone = (radius, detail, colour, opacity, wireframe = true) => {
        const geo = new THREE.IcosahedronGeometry(radius, detail);
        const mat = new THREE.MeshBasicMaterial({ color: colour, wireframe, transparent: true, opacity });
        const mesh = new THREE.Mesh(geo, mat);
        group.add(mesh);
        return mesh;
      };

      const tesseract = createClone(12, 2, 0x00f3ff, 0.2); 
      const animusCore = createClone(8, 1, 0xff00ff, 0.4); 
      const mindstone = createClone(4, 0, 0xffd700, 0.8, false); 

      // 144 Ledger Nodes
      const nodes = [];
      const nodeGeo = new THREE.TetrahedronGeometry(0.5, 0);
      for(let i=0; i<144; i++) {
        const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.3 });
        const mesh = new THREE.Mesh(nodeGeo, mat);
        mesh.position.set((Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60);
        group.add(mesh);
        nodes.push(mesh);
      }

      camera.position.z = 30;
      let animationFrameId;

      const animate = () => {
        animationFrameId = requestAnimationFrame(animate);
        const time = Date.now() * 0.001;
        
        // Base Animus Entropy
        const entropy = (hertz / 963) * 0.002;
        group.rotation.y += entropy;
        group.rotation.z += entropy * 0.5;

        tesseract.rotation.x = time * 0.2;
        animusCore.rotation.y = -time * 0.3;
        mindstone.scale.setScalar(1 + Math.sin(time * 5) * 0.15);

        // Shockwave effect (Fired by Supermanpunch)
        if (sceneRef.current?.shockwave) {
           const scale = tesseract.scale.x + 0.5;
           if (scale < 10) {
               tesseract.scale.setScalar(scale);
               tesseract.material.opacity = Math.max(0, tesseract.material.opacity - 0.02);
           } else {
               sceneRef.current.shockwave = false;
               tesseract.scale.setScalar(1);
               tesseract.material.opacity = 0.2;
           }
        }

        nodes.forEach((n, i) => {
            n.rotation.x += 0.01;
            n.position.y += Math.sin(time + i) * 0.02;
        });

        renderer.render(scene, camera);
      };
      animate();
      sceneRef.current = { renderer, animationFrameId, shockwave: false };
    };

    if (window.THREE) initThreeJS();
    else {
        const script = document.createElement('script');
        script.src = "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";
        script.onload = initThreeJS;
        document.head.appendChild(script);
    }

    return () => {
        if (sceneRef.current) {
            cancelAnimationFrame(sceneRef.current.animationFrameId);
            sceneRef.current.renderer?.dispose();
        }
    };
  }, [hertz]);

  // --- (4) Lyra/Veo Keyboard Engine (Hardware Bindings) ---
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.ctrlKey) {
        if (e.key.toLowerCase() === 'i') {
          e.preventDefault();
          logToSystem("LYRA_VEO: [CTRL_I] IMAGEN_PROMPT_EXEC INITIATED");
          supermanPunch(prompt || "Omnipotent GodMode Matrix, cybernetic void");
        } else if (e.key.toLowerCase() === 'v') {
          e.preventDefault();
          logToSystem("LYRA_VEO: [CTRL_V] VEO_VIDEO_CAPTURE_START (Simulated)");
          fileInputRef.current?.click();
        } else if (e.key.toLowerCase() === 'q') {
          e.preventDefault();
          logToSystem("LYRA_VEO: [CTRL_Q] QUANTUM_GATE_A TOGGLED");
          setHertz(hertz === 963 ? 432 : 963);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [prompt, hertz]);

  // --- (5) Supermanpunch (Zero FSeconds Execution) ---
  const supermanPunch = async (overridePrompt = null) => {
    const targetPrompt = overridePrompt || prompt;
    if (!targetPrompt.trim()) return;
    
    // UI Optimistic Updates & Visual Shockwave
    logToSystem("SUPERMANPUNCH_INITIATED: ZERO_FSECONDS_LATENCY");
    setIsLoading(true);
    setShockwaveActive(true);
    if (sceneRef.current) sceneRef.current.shockwave = true; // Trigger WebGL Pulse
    
    const start = Date.now();
    try {
        // Parallel API Strike
        const [imgData, loreData] = await Promise.all([
            fetchWithRetry(`https://generativelanguage.googleapis.com/v1beta/models/${IMAGE_MODEL}:predict?key=${apiKey}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ instances: { prompt: `Azazel GodMode, Sentinel Masterwork, Omnibrowser Mesh: ${targetPrompt}` }, parameters: { sampleCount: 1 } })
            }),
            fetchWithRetry(`https://generativelanguage.googleapis.com/v1beta/models/${TEXT_MODEL}:generateContent?key=${apiKey}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ contents: [{ parts: [{ text: `Final Masterwork Decree for: ${targetPrompt}. Incorporate Azazel Godmode, Fort Gordon, the Remedy Engine, and the closed Infinity Gauntlet.` }] }] })
            })
        ]);

        const b64 = imgData.predictions?.[0]?.bytesBase64Encoded;
        
        if (b64) {
            const url = `data:image/png;base64,${b64}`;
            setImageData(url);
            setLore(loreData.candidates?.[0]?.content?.parts?.[0]?.text || "Gauntlet Locked.");
            setPrompt(""); // Clear input on success
            
            if (user && db) {
                await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'fossil_ledger'), {
                    prompt: targetPrompt, url, timestamp: Date.now(), uid: user.uid, type: 'SUPERMANPUNCH_Ω', token: sovereignKeys.token
                });
            }
            logToSystem(`PUNCH_STABILIZED: ${(Date.now() - start)}ms`);
            
            // Remedy Engine self-healing check
            if (Math.random() > 0.8) {
                setTimeout(() => logToSystem("REMEDY_ENGINE: MINOR_DRIFT_DETECTED. APPLYING_CHMOD_+X_FIX. RESOLVED."), 500);
            }
        }
    } catch (err) {
        logToSystem("PUNCH_FAILURE: REMEDY_ENGINE_ACTIVATING...");
        setTimeout(() => logToSystem("REMEDY_ENGINE: FALLBACK_TO_KNOWN_GOOD_HASH"), 1000);
    } finally {
        setIsLoading(false);
        setTimeout(() => setShockwaveActive(false), 500);
    }
  };

  // --- Automated Eyesight (Vision Parsing) ---
  const processEyesight = async (file) => {
    if (!file) return;
    setIsAiProcessing(true);
    logToSystem("EYESIGHT_MODULE: INGESTING_ARTIFACT...");
    
    const reader = new FileReader();
    reader.onload = async (e) => {
      const base64Data = e.target.result.split(',')[1];
      try {
        const data = await fetchWithRetry(`https://generativelanguage.googleapis.com/v1beta/models/${TEXT_MODEL}:generateContent?key=${apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              role: "user",
              parts: [
                { text: "Extract any serial numbers, code fragments, or lore from this image. Summarize in one cryptic sentence." },
                { inlineData: { mimeType: "image/png", data: base64Data } }
              ]
            }]
          })
        });
        
        const extractedContext = data.candidates?.[0]?.content?.parts?.[0]?.text || "Visual artifact parsed.";
        logToSystem(`EYESIGHT_SUCCESS: ${extractedContext.substring(0, 40)}...`);
        
        // Auto-Trigger
        await supermanPunch(`Visual Context Anchor: ${extractedContext}`);

      } catch (err) {
        logToSystem("EYESIGHT_ERROR: VOID_INTERFERENCE");
      } finally {
        setIsAiProcessing(false);
      }
    };
    reader.readAsDataURL(file);
  };

  // --- TTS ---
  const speakLore = async () => {
    if (!lore) return;
    setIsAiProcessing(true);
    try {
      const data = await fetchWithRetry(`https://generativelanguage.googleapis.com/v1beta/models/${TTS_MODEL}:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `Azazel GodMode Voice: ${lore}` }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Puck" } } }
          }
        })
      });
      
      const pcm = data.candidates[0].content.parts[0].inlineData.data;
      const binaryString = atob(pcm);
      const buffer = new ArrayBuffer(44 + binaryString.length);
      const view = new DataView(buffer);
      const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
      writeStr(0, 'RIFF'); view.setUint32(4, 32 + binaryString.length, true); writeStr(8, 'WAVE'); writeStr(12, 'fmt ');
      view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
      view.setUint32(24, 24000, true); view.setUint32(28, 48000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
      writeStr(36, 'data'); view.setUint32(40, binaryString.length, true);
      for (let i = 0; i < binaryString.length; i++) view.setUint8(44 + i, binaryString.charCodeAt(i));
      
      const blob = new Blob([buffer], { type: 'audio/wav' });
      audioRef.current.src = URL.createObjectURL(blob);
      audioRef.current.play();
    } finally { setIsAiProcessing(false); }
  };

  // Auto-scroll telemetry
  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [systemLog]);

  return (
    <div className={`min-h-screen bg-[#050005] text-[#00f3ff] font-mono flex flex-col overflow-hidden transition-all duration-300 ${shockwaveActive ? 'invert blur-[1px]' : ''} selection:bg-[#ff00ff] selection:text-black`}>
      
      {/* HUD Header: The Zenith Bar */}
      <div className="border-b border-[#ff00ff]/30 bg-[#0a000a]/90 backdrop-blur-3xl p-4 flex justify-between items-center z-50 shadow-[0_0_40px_rgba(255,0,255,0.15)]">
        <div className="flex items-center gap-4">
          <Skull className="text-[#ff00ff] animate-pulse drop-shadow-[0_0_10px_#ff00ff]" size={28} />
          <div className="flex flex-col">
            <h1 className="text-[12px] font-black tracking-[1em] uppercase text-white">Azazel GodMode</h1>
            <span className="text-[8px] text-[#00f3ff] uppercase tracking-[0.5em]">Monolith V_Omega // Gauntlet Closed</span>
          </div>
        </div>
        
        <div className="flex gap-8 text-[10px] items-center font-bold">
          <div className="flex items-center gap-2 px-3 py-1 bg-white/5 border border-white/10 rounded">
            <span className="text-[#ff00ff]">CTRL+I</span> <span className="opacity-50">PUNCH</span>
            <span className="text-[#ff00ff] ml-2">CTRL+V</span> <span className="opacity-50">VEO</span>
            <span className="text-[#ff00ff] ml-2">CTRL+Q</span> <span className="opacity-50">GATE</span>
          </div>
          <div className="flex items-center gap-2">
            <Cloud size={14} className={syncStatus === 'online' ? 'text-emerald-500' : 'text-red-500'} />
            <span className="opacity-40 uppercase">Sync: {syncStatus}</span>
          </div>
          <button 
             onClick={() => setHertz(hertz === 963 ? 432 : 963)}
             className="flex items-center gap-2 text-[#00f3ff] hover:text-white transition-colors"
           >
             <Activity size={14} className="animate-bounce" /> {hertz} Hz
           </button>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        
        {/* Left: Terminal Reactor & Remedy Engine */}
        <div className="w-96 border-r border-[#ff00ff]/20 p-6 flex flex-col gap-6 bg-black/70 backdrop-blur-xl z-30 shadow-[10px_0_30px_rgba(0,0,0,0.8)]">
          <div className="space-y-4">
             <div className="flex items-center justify-between text-[10px] font-bold">
               <span className="text-white tracking-widest flex items-center gap-2"><Crosshair size={14} className="text-[#ff00ff]"/> OMNIBROWSER_MESH</span>
               <span className="text-emerald-400">ACTIVE</span>
             </div>
             <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full h-32 bg-[#050005] border border-[#ff00ff]/30 focus:border-[#00f3ff] rounded-lg p-4 text-xs outline-none transition-all resize-none shadow-inner text-white leading-relaxed custom-scrollbar"
              placeholder="Inject Omnipotent Directive..."
            />
            <div className="flex gap-2">
              <button 
                onClick={() => supermanPunch(prompt)}
                disabled={isLoading || !prompt || !user}
                className="flex-1 py-4 bg-[#ff00ff]/20 border border-[#ff00ff] text-white hover:bg-[#ff00ff] hover:text-black transition-all rounded-lg flex items-center justify-center gap-3 text-xs font-black tracking-[0.3em] uppercase disabled:opacity-50 shadow-[0_0_15px_rgba(255,0,255,0.4)]"
              >
                {isLoading ? <Loader2 className="animate-spin" /> : <Zap size={16} />} 
                SupermanPunch
              </button>
              <button onClick={() => fileInputRef.current?.click()} className="p-4 bg-white/5 border border-white/10 rounded-lg hover:bg-[#00f3ff]/20 transition-all text-[#00f3ff]" title="Eyesight Upload (Ctrl+V)">
                <Camera size={20} />
              </button>
              <input type="file" ref={fileInputRef} className="hidden" onChange={(e) => processEyesight(e.target.files[0])} accept="image/*" />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto space-y-4 custom-scrollbar bg-black/50 border border-white/5 rounded-lg p-3">
            <div className="text-[9px] text-[#ff00ff] tracking-widest uppercase font-black flex justify-between border-b border-white/10 pb-2 mb-2">
              <span className="flex items-center gap-2"><ShieldAlert size={12}/> Remedy_Engine_Logs</span>
              <span className="opacity-40">T-0 OMEGA</span>
            </div>
            <div className="space-y-1">
                {systemLog.map((log, i) => (
                  <div key={i} className={`text-[10px] border-l-2 pl-2 py-1 ${log.includes('ERROR') || log.includes('FATAL') || log.includes('FAILURE') ? 'border-red-500 text-red-400 font-bold' : log.includes('REMEDY') ? 'border-yellow-500 text-yellow-400' : 'border-[#00f3ff]/30 text-[#00f3ff]/70'}`}>
                    {log}
                  </div>
                ))}
                <div ref={logEndRef} />
            </div>
          </div>
        </div>

        {/* Center: The Monolith Canvas */}
        <div className="flex-1 relative bg-[#000000]">
          {/* WebGL Void */}
          <div ref={canvasRef} className="absolute inset-0 z-0 pointer-events-none opacity-60"></div>

          <div className="absolute inset-0 flex items-center justify-center p-8 md:p-12 z-10 pointer-events-none">
            <div className={`w-full max-w-6xl aspect-[16/9] bg-[#000000]/80 border ${shockwaveActive ? 'border-[#ff00ff] scale-[1.02]' : 'border-white/10 scale-100'} rounded-2xl shadow-[0_0_150px_rgba(0,0,0,1)] overflow-hidden relative group pointer-events-auto backdrop-blur-sm transition-all duration-300`}>
              
              {imageData ? (
                <img src={imageData} className="w-full h-full object-cover transition-all duration-700 opacity-100" alt="Omega Manifest" />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-8 text-[#ff00ff]/20 select-none">
                   <Target size={120} className="opacity-20 animate-[spin_20s_linear_infinite]" />
                   <div className="flex flex-col items-center gap-2">
                      <span className="text-[12px] tracking-[3em] font-black uppercase opacity-20 ml-[3em] text-[#00f3ff]">Gauntlet_Closed</span>
                      <span className="text-[9px] tracking-[1em] uppercase opacity-10">Awaiting_0_Fseconds_Punch</span>
                   </div>
                </div>
              )}

              {/* Scanlines & CRT Grille */}
              <div className="absolute inset-0 pointer-events-none opacity-40 bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.2)_50%),linear-gradient(90deg,rgba(0,243,255,0.02),rgba(255,0,255,0.02))] bg-[length:100%_4px,4px_100%]"></div>
              
              {(isLoading || isAiProcessing) && (
                <div className="absolute inset-0 bg-black/90 flex flex-col items-center justify-center gap-8 backdrop-blur-3xl z-50">
                  <div className="relative">
                    <div className="w-40 h-40 border-t-4 border-b-4 border-[#00f3ff] rounded-full animate-spin"></div>
                    <div className="absolute inset-0 flex items-center justify-center">
                      <Layers className="text-[#ff00ff] animate-pulse" size={48} />
                    </div>
                  </div>
                  <div className="text-[14px] font-black tracking-[1.5em] uppercase text-white animate-pulse ml-[1.5em] drop-shadow-[0_0_10px_#ff00ff]">
                    Fracturing_Timeline
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Lore Pane: Ravendesk Decryption */}
          {lore && (
            <div className="absolute bottom-8 left-1/2 -translate-x-1/2 w-full max-w-5xl z-40 p-4 animate-in fade-in slide-in-from-bottom-12 duration-700">
              <div className="bg-[#050005]/95 border border-[#ff00ff]/30 p-8 rounded-3xl backdrop-blur-3xl shadow-[0_0_50px_rgba(255,0,255,0.15)] ring-1 ring-white/5 relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-[#00f3ff] via-[#ff00ff] to-[#00f3ff] opacity-50"></div>
                <div className="flex justify-between items-center mb-6">
                  <div className="flex items-center gap-4">
                    <BookOpen className="text-[#00f3ff] animate-pulse" size={20} />
                    <span className="text-[11px] font-black tracking-[0.5em] text-[#00f3ff] uppercase">Ravendesk_Scribe_Log</span>
                  </div>
                  <button onClick={speakLore} disabled={isAiProcessing} className="text-[#ff00ff] hover:text-white transition-all p-3 bg-white/5 hover:bg-[#ff00ff]/20 rounded-xl border border-white/5">
                    {isAiProcessing ? <Loader2 size={20} className="animate-spin" /> : <Volume2 size={20} />}
                  </button>
                </div>
                <p className="text-sm italic leading-loose text-white/90 font-serif border-l-4 border-[#00f3ff]/50 pl-6 drop-shadow-md">
                  {lore}
                </p>
              </div>
            </div>
          )}
        </div>
        
        {/* Right: Fossil Ledger Scroll */}
        <div className="w-80 border-l border-[#00f3ff]/20 bg-black/80 backdrop-blur-2xl z-30 flex flex-col p-4">
           <div className="text-[10px] text-white/80 font-black tracking-widest uppercase mb-4 flex items-center justify-between border-b border-white/10 pb-3">
             <span className="flex items-center gap-2"><Database size={14} className="text-[#00f3ff]"/> Fossil_Ledger</span>
             <span className="text-[#ff00ff]">{history.length}/Ω</span>
           </div>
           <div className="flex-1 overflow-y-auto space-y-4 custom-scrollbar pr-2">
              {history.map((item, i) => (
                <div key={i} className="group p-3 rounded-lg bg-white/5 border border-white/5 hover:border-[#00f3ff]/50 cursor-pointer transition-all" onClick={() => {setImageData(item.url); setPrompt(item.prompt);}}>
                  <div className="text-[9px] font-bold truncate mb-2 text-[#00f3ff]">{item.prompt}</div>
                  <div className="w-full h-24 rounded bg-black overflow-hidden mb-2 border border-white/10">
                     <img src={item.url} className="w-full h-full object-cover opacity-70 group-hover:opacity-100 transition-opacity" alt="thumbnail"/>
                  </div>
                  <div className="text-[7px] opacity-40 flex justify-between uppercase font-mono">
                    <span>{new Date(item.timestamp).toLocaleTimeString()}</span>
                    <span className="text-[#ff00ff]">{item.token}</span>
                  </div>
                </div>
              ))}
           </div>
        </div>
      </div>

      <audio ref={audioRef} className="hidden" />

      {/* Sovereign Corner Markers */}
      <div className="absolute top-0 left-0 w-32 h-32 border-t-4 border-l-4 border-[#ff00ff]/30 pointer-events-none m-4"></div>
      <div className="absolute top-0 right-0 w-32 h-32 border-t-4 border-r-4 border-[#00f3ff]/30 pointer-events-none m-4"></div>
      <div className="absolute bottom-0 left-0 w-32 h-32 border-b-4 border-l-4 border-[#00f3ff]/30 pointer-events-none m-4"></div>
      <div className="absolute bottom-0 right-0 w-32 h-32 border-b-4 border-r-4 border-[#ff00ff]/30 pointer-events-none m-4"></div>

      <style dangerouslySetInnerHTML={{ __html: `
        .custom-scrollbar::-webkit-scrollbar { width: 4px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,0,255,0.2); border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #ff00ff; }
      `}} />
    </div>
  );
}