import { useState, useEffect, useRef } from "react";
import { db } from "./firebase";
import { ref, onValue, set, update } from "firebase/database";

// ─── CONSTANTS ───────────────────────────────────────────────────────────────

const GROUPS = [
  { time: "10:44", money: "Walsh",     players: ["Walsh","Beckwith","Coffey","Procacci","Seip"],         guests: ["Beckwith","Coffey"] },
  { time: "10:52", money: "Schwartz",  players: ["Schwartz","Paradise","Boyce","Pratt","Masucci"],       guests: ["Paradise","Boyce"] },
  { time: "11:00", money: "Tauber",    players: ["Tauber","Kim","Bascome","Evans","Noortheok"],           guests: ["Kim","Evans","Noortheok"] },
  { time: "11:08", money: "Yandle",    players: ["Yandle","Marzano","Cassano","Jaffa","Doering"],        guests: [] },
  { time: "11:16", money: "Hill",      players: ["Hill","Fertig","N LaRocca","J LaRocca","Beck"],        guests: ["Beck"] },
  { time: "11:24", money: "Solaimani", players: ["Solaimani","Weiher","Salzman","Marsh","Motwani"],      guests: [] },
];

const ALL_PLAYERS = GROUPS.flatMap(g => g.players);
const PAR         = [4,5,3,4,4,3,4,5,4,  4,3,5,4,4,3,5,4,4];
const HDCP_STROKE = [13,1,17,5,9,15,3,7,11, 14,18,2,10,6,16,4,8,12];
const PAR3_HOLES  = [2,5,10,13,16]; // 0-indexed

function getNetPar(courseHdcp, hole) {
  const s = HDCP_STROKE[hole];
  let extra = 0;
  if (courseHdcp >= s)      extra = 1;
  if (courseHdcp >= s + 18) extra = 2;
  return PAR[hole] + extra;
}

function makeDefaultState() {
  const handicaps = {}, scores = {}, greenies = {};
  ALL_PLAYERS.forEach(p => {
    handicaps[p] = 18;
    scores[p]    = Array(18).fill(null);
  });
  PAR3_HOLES.forEach(h => {
    ALL_PLAYERS.forEach(p => { greenies[`${h}_${p}`] = { winner: false, threePutt: false }; });
  });
  return { handicaps, scores, greenies, paceStart: null };
}

// ─── APP ─────────────────────────────────────────────────────────────────────

export default function App() {
  const [view,          setView]         = useState("home");
  const [gameState,     setGameState]    = useState(null);   // loaded from Firebase
  const [connected,     setConnected]    = useState(false);
  const [selectedGroup, setSelectedGroup]= useState(0);
  const [currentHole,   setCurrentHole]  = useState(0);
  const writeTimer = useRef(null);

  // ── Load from Firebase once on mount ──
  useEffect(() => {
    const gameRef = ref(db, "thunderbirds2024");
    const unsub = onValue(gameRef, (snap) => {
      setConnected(true);
      if (snap.exists()) {
        setGameState(snap.val());
      } else {
        // First load — write defaults
        const defaults = makeDefaultState();
        set(gameRef, defaults);
        setGameState(defaults);
      }
    });
    return () => unsub();
  }, []);

  // ── Write helpers (debounced for scores) ──
  function writeField(path, value) {
    const r = ref(db, `thunderbirds2024/${path}`);
    set(r, value);
  }

  function setScore(player, hole, rawVal) {
    const val = rawVal === "" ? null : parseInt(rawVal) || null;
    const safeName = player.replace(/ /g, "_");
    const path = `thunderbirds2024/scores/${safeName}/${hole}`;
    set(ref(db, path), val);
    // Optimistic local update
    setGameState(prev => {
      const scores = { ...prev.scores, [player]: [...(prev.scores[player] || Array(18).fill(null))] };
      scores[player][hole] = val;
      return { ...prev, scores };
    });
  }

  function setHandicap(player, val) {
    const safeName = player.replace(/ /g, "_");
    const parsed = parseInt(val) || 0;
    writeField(`handicaps/${safeName}`, parsed);
    setGameState(prev => ({ ...prev, handicaps: { ...prev.handicaps, [player]: parsed } }));
  }

  function setGreenie(hole, player, type, value) {
    const key = `${hole}_${player}`;
    const safeName = player.replace(/ /g, "_");
    const safeKey  = `${hole}_${safeName}`;
    writeField(`greenies/${safeKey}/${type}`, value);
    setGameState(prev => {
      const greenies = { ...prev.greenies };
      greenies[key]  = { ...(greenies[key] || {}), [type]: value };
      return { ...prev, greenies };
    });
  }

  function setPaceStart(val) {
    writeField("paceStart", val);
    setGameState(prev => ({ ...prev, paceStart: val }));
  }

  // ── Derived helpers ──
  function getScore(player, hole) {
    return gameState?.scores?.[player]?.[hole] ?? null;
  }
  function getHandicap(player) {
    return gameState?.handicaps?.[player] ?? 18;
  }
  function netScore(player, hole) {
    const gross = getScore(player, hole);
    if (gross === null) return null;
    const ch = getHandicap(player);
    return gross - (getNetPar(ch, hole) - PAR[hole]);
  }
  function totalGross(player) {
    return (gameState?.scores?.[player] || []).reduce((a,v) => a + (v||0), 0);
  }
  function totalNet(player) {
    const ch = getHandicap(player);
    return (gameState?.scores?.[player] || []).reduce((a,v,i) => {
      if (!v) return a;
      return a + v - (getNetPar(ch,i) - PAR[i]);
    }, 0);
  }

  function computeSkins() {
    const result = {};
    let carried = [];
    for (let h = 0; h < 18; h++) {
      const nets = ALL_PLAYERS.map(p => ({ p, net: netScore(p,h) })).filter(x => x.net !== null);
      if (!nets.length) { carried.push(h); result[h] = { pending: true }; continue; }
      const min = Math.min(...nets.map(x=>x.net));
      const winners = nets.filter(x=>x.net===min);
      if (winners.length === 1) {
        result[h] = { winner: winners[0].p, net: min, carriedFrom: carried.length };
        carried = [];
      } else {
        result[h] = { tied: winners.map(x=>x.p), net: min };
        carried.push(h);
      }
    }
    return result;
  }

  function computeTwoBall() {
    return GROUPS.map(g => {
      let total = 0;
      const holes = Array(18).fill(null).map((_,h) => {
        const nets = g.players.map(p => netScore(p,h)).filter(x=>x!==null).sort((a,b)=>a-b);
        if (nets.length < 2) return null;
        const sum = nets[0] + nets[1];
        total += sum;
        return sum;
      });
      return { group: g, holes, total };
    });
  }

  // ── Loading screen ──
  if (!gameState) return (
    <div style={S.loading}>
      <div style={S.loadingInner}>
        <div style={S.loadingIcon}>⛳</div>
        <div style={S.loadingText}>{connected ? "Loading round..." : "Connecting..."}</div>
      </div>
    </div>
  );

  const skinData   = computeSkins();
  const twoBallData = computeTwoBall();

  const props = { gameState, setScore, setHandicap, setGreenie, setPaceStart, netScore, totalGross, totalNet, getScore, getHandicap, skinData, twoBallData, selectedGroup, setSelectedGroup, currentHole, setCurrentHole, connected };

  if (view === "home")        return <HomeView      setView={setView} connected={connected} />;
  if (view === "setup")       return <SetupView     setView={setView} {...props} />;
  if (view === "scorecard")   return <Shell view={view} setView={setView} connected={connected}><ScorecardView   {...props} /></Shell>;
  if (view === "leaderboard") return <Shell view={view} setView={setView} connected={connected}><LeaderboardView {...props} /></Shell>;
  if (view === "skins")       return <Shell view={view} setView={setView} connected={connected}><SkinsView       {...props} /></Shell>;
  if (view === "greenies")    return <Shell view={view} setView={setView} connected={connected}><GreeniesView    {...props} /></Shell>;
  if (view === "pace")        return <Shell view={view} setView={setView} connected={connected}><PaceView        {...props} /></Shell>;
  return null;
}

// ─── SHELL ───────────────────────────────────────────────────────────────────

function Shell({ children, view, setView, connected }) {
  const tabs = [
    { v:"scorecard",   icon:"📋", label:"Card"  },
    { v:"leaderboard", icon:"🏆", label:"Board" },
    { v:"skins",       icon:"🎯", label:"Skins" },
    { v:"greenies",    icon:"🏌️", label:"Green" },
    { v:"pace",        icon:"⏱", label:"Pace"  },
  ];
  return (
    <div style={S.shell}>
      <div style={S.topBar}>
        <button style={S.homeBtn} onClick={() => setView("home")}>⛳</button>
        <span style={S.topBarTitle}>THUNDERBIRDS</span>
        <span style={{...S.dot, backgroundColor: connected ? "#2d6a4f" : "#8b1a1a"}} title={connected?"Live":"Offline"} />
      </div>
      <div style={S.scrollArea}>{children}</div>
      <div style={S.bottomNav}>
        {tabs.map(t => (
          <button key={t.v} style={{...S.navTab, ...(view===t.v ? S.navTabActive : {})}} onClick={() => setView(t.v)}>
            <span style={S.navIcon}>{t.icon}</span>
            <span style={S.navLabel}>{t.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── HOME ────────────────────────────────────────────────────────────────────

function HomeView({ setView, connected }) {
  return (
    <div style={S.homeWrap}>
      <div style={S.homeBg} />
      <div style={S.homeInner}>
        <div style={S.homeBadge}>✈️ FRIDAY INVITATIONAL</div>
        <h1 style={S.homeTitle}>THUNDER<br/>BIRDS</h1>
        <p style={S.homeSub}>6 Groups · 30 Players · $3,000 Pot</p>
        <div style={{display:"flex", alignItems:"center", justifyContent:"center", gap:"6px", marginBottom:"20px"}}>
          <span style={{...S.dot, backgroundColor: connected?"#2d6a4f":"#8b1a1a", width:"8px", height:"8px"}}/>
          <span style={{color: connected?"#6fcf97":"#e57373", fontSize:"12px"}}>{connected ? "Live sync active" : "Connecting..."}</span>
        </div>
        <div style={S.potRow}>
          {[["🏌️","Greenies","$750"],["🎯","Net Skins","$750"],["🏆","2 Low Net","$1,500"]].map(([icon,label,amt]) => (
            <div key={label} style={S.potCard}>
              <div style={S.potIcon}>{icon}</div>
              <div style={S.potAmt}>{amt}</div>
              <div style={S.potLabel}>{label}</div>
            </div>
          ))}
        </div>
        <button style={S.primaryBtn} onClick={() => setView("setup")}>⚙️ Set Handicaps</button>
        <button style={S.secondaryBtn} onClick={() => setView("scorecard")}>📋 Enter Scores</button>
        <div style={S.homeGrid}>
          {[["🏆 Leaderboard","leaderboard"],["🎯 Skins","skins"],["🏌️ Greenies","greenies"],["⏱ Pace","pace"]].map(([l,v]) => (
            <button key={v} style={S.homeGridBtn} onClick={() => setView(v)}>{l}</button>
          ))}
        </div>
        <p style={S.homeNote}>Money holder collects · Ready golf · 3:40 or under ⛳</p>
      </div>
    </div>
  );
}

// ─── SETUP ───────────────────────────────────────────────────────────────────

function SetupView({ setView, getHandicap, setHandicap }) {
  return (
    <div style={S.shell}>
      <div style={S.topBar}>
        <button style={S.homeBtn} onClick={() => setView("home")}>←</button>
        <span style={S.topBarTitle}>HANDICAPS</span>
        <button style={{...S.homeBtn, color:"#6fcf97", fontSize:"14px"}} onClick={() => setView("scorecard")}>Done ✓</button>
      </div>
      <div style={S.scrollArea}>
        {GROUPS.map((g, gi) => (
          <div key={gi} style={S.setupGroup}>
            <div style={S.setupGroupHeader}>
              <span style={S.accentText}>{g.time}</span>
              <span style={S.dimText}>💰 {g.money} collects</span>
            </div>
            {g.players.map(p => (
              <div key={p} style={S.hdcpRow}>
                <span style={S.hdcpName}>{p}{g.guests.includes(p) ? " (G)":""}</span>
                <div style={S.hdcpControls}>
                  <button style={S.smallBtn} onClick={() => setHandicap(p, Math.max(0, getHandicap(p)-1))}>−</button>
                  <input
                    type="number" min="0" max="36"
                    value={getHandicap(p)}
                    onChange={e => setHandicap(p, e.target.value)}
                    style={S.hdcpInput}
                  />
                  <button style={S.smallBtn} onClick={() => setHandicap(p, Math.min(36, getHandicap(p)+1))}>+</button>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── SCORECARD ───────────────────────────────────────────────────────────────

function ScorecardView({ selectedGroup, setSelectedGroup, currentHole, setCurrentHole, getScore, setScore, getHandicap, netScore, setGreenie, gameState }) {
  const group = GROUPS[selectedGroup];

  function handleGreenie(hole, player, type) {
    const key = `${hole}_${player}`;
    const cur = gameState.greenies?.[key] || {};
    if (type === "winner") {
      const newVal = !cur.winner;
      if (newVal) {
        // Clear other winners on same hole in same group
        group.players.forEach(p => {
          if (p !== player) {
            const k = `${hole}_${p}`;
            const d = gameState.greenies?.[k] || {};
            if (d.winner) setGreenie(hole, p, "winner", false);
          }
        });
      }
      setGreenie(hole, player, "winner", newVal);
    } else {
      setGreenie(hole, player, "threePutt", !cur.threePutt);
    }
  }

  const scoreDiff = (player, hole) => {
    const n = netScore(player, hole);
    if (n === null) return null;
    return n - PAR[hole];
  };

  const diffColor = (d) => {
    if (d === null) return C.textDim;
    if (d <= -2) return "#f0c040";
    if (d === -1) return "#6fcf97";
    if (d === 0)  return "#7ab8f5";
    if (d === 1)  return "#e8935a";
    return "#e57373";
  };

  return (
    <div>
      {/* Group tabs */}
      <div style={S.chipRow}>
        {GROUPS.map((g,i) => (
          <button key={i} style={{...S.chip,...(selectedGroup===i?S.chipActive:{})}} onClick={() => setSelectedGroup(i)}>
            {g.time}
          </button>
        ))}
      </div>
      <div style={S.infoBar}>💰 {group.money} collects · {group.guests.length ? `Guests: ${group.guests.join(", ")}` : "No guests"}</div>

      {/* Hole selector */}
      <div style={S.holeChipRow}>
        {Array(18).fill(null).map((_,h) => (
          <button key={h}
            style={{...S.holeChip,...(currentHole===h?S.holeChipActive:{}),...(PAR3_HOLES.includes(h)?S.holeChipPar3:{})}}
            onClick={() => setCurrentHole(h)}>
            {h+1}
          </button>
        ))}
      </div>

      {/* Hole card */}
      <div style={S.holeCard}>
        <div style={S.holeCardTop}>
          <div>
            <span style={S.holeNumText}>HOLE {currentHole+1}</span>
            <span style={S.holeMetaText}>Par {PAR[currentHole]}  ·  Stroke {HDCP_STROKE[currentHole]}</span>
          </div>
          {PAR3_HOLES.includes(currentHole) && <span style={S.greeniePill}>🏌️ Greenie</span>}
        </div>

        {group.players.map(player => {
          const gross = getScore(player, currentHole);
          const ch    = getHandicap(player);
          const np    = getNetPar(ch, currentHole);
          const d     = scoreDiff(player, currentHole);
          const gKey  = `${currentHole}_${player}`;
          const gData = gameState.greenies?.[gKey] || {};
          const net   = netScore(player, currentHole);

          return (
            <div key={player} style={S.playerEntry}>
              <div style={S.playerMeta}>
                <span style={S.playerNameText}>{player}</span>
                <span style={S.playerHdcpText}>Hdcp {ch} · Net Par {np}</span>
              </div>
              <div style={S.scoreRow}>
                <button style={S.adjBtn} onClick={() => setScore(player, currentHole, Math.max(1,(gross||PAR[currentHole])-1))}>−</button>
                <input
                  type="number" min="1" max="12"
                  value={gross ?? ""}
                  onChange={e => setScore(player, currentHole, e.target.value)}
                  style={S.grossInput}
                  placeholder="—"
                />
                <button style={S.adjBtn} onClick={() => setScore(player, currentHole, (gross||PAR[currentHole])+1)}>+</button>
                {d !== null && (
                  <span style={{...S.netPill, backgroundColor: diffColor(d)+"22", color: diffColor(d), border:`1px solid ${diffColor(d)}44`}}>
                    {d < 0 ? d : d === 0 ? "E" : `+${d}`} ({net})
                  </span>
                )}
              </div>
              {PAR3_HOLES.includes(currentHole) && (
                <div style={S.greenieActions}>
                  <button style={{...S.greenieActionBtn,...(gData.winner&&!gData.threePutt?S.greenieWin:{})}}
                    onClick={() => handleGreenie(currentHole, player, "winner")}>
                    📍 Closest
                  </button>
                  <button style={{...S.greenieActionBtn,...(gData.threePutt?S.greeniePutt:{})}}
                    onClick={() => handleGreenie(currentHole, player, "threePutt")}>
                    😬 3-Putt
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Running totals */}
      <div style={S.card}>
        <div style={S.cardTitle}>RUNNING TOTALS</div>
        <div style={{display:"grid", gridTemplateColumns:"auto 1fr repeat(4,auto)", gap:"0", alignItems:"center"}}>
          <div style={S.thCell}>#</div>
          <div style={S.thCell}>Player</div>
          <div style={S.thCell}>F</div>
          <div style={S.thCell}>B</div>
          <div style={S.thCell}>Tot</div>
          <div style={S.thCell}>Net</div>
          {group.players.map(p => {
            const sc = gameState.scores?.[p] || Array(18).fill(null);
            const fg = sc.slice(0,9).reduce((a,v)=>a+(v||0),0);
            const bg = sc.slice(9).reduce((a,v)=>a+(v||0),0);
            const fn = sc.slice(0,9).reduce((a,v,i)=>{
              if(!v) return a;
              return a+v-(getNetPar(getHandicap(p),i)-PAR[i]);
            },0);
            const bn = sc.slice(9).reduce((a,v,i)=>{
              if(!v) return a;
              return a+v-(getNetPar(getHandicap(p),i+9)-PAR[i+9]);
            },0);
            return [
              <div key={p+"r"} style={S.tdCell}>—</div>,
              <div key={p+"n"} style={{...S.tdCell, color:C.text, fontWeight:"600"}}>{p}</div>,
              <div key={p+"f"} style={S.tdCell}>{fg||"—"}</div>,
              <div key={p+"b"} style={S.tdCell}>{bg||"—"}</div>,
              <div key={p+"t"} style={{...S.tdCell, color:C.white, fontWeight:"bold"}}>{(fg+bg)||"—"}</div>,
              <div key={p+"net"} style={{...S.tdCell, color:C.accent}}>{(fn+bn)||"—"}</div>,
            ];
          })}
        </div>
      </div>

      {/* 2-Ball running */}
      <TwoBallCard group={group} netScore={netScore} />
    </div>
  );
}

function TwoBallCard({ group, netScore }) {
  const holes = Array(18).fill(null).map((_,h) => {
    const nets = group.players.map(p => netScore(p,h)).filter(x=>x!==null).sort((a,b)=>a-b);
    if (nets.length < 2) return null;
    return nets[0]+nets[1];
  });
  const total = holes.reduce((a,v)=>a+(v||0),0);
  const parTotal2 = PAR.reduce((a,v)=>a+v,0)*2;

  return (
    <div style={S.card}>
      <div style={S.cardTitle}>2-BALL RUNNING  <span style={{color:C.accent, float:"right"}}>{total||"—"}</span></div>
      <div style={{display:"flex", flexWrap:"wrap", gap:"4px"}}>
        {holes.map((s,i) => (
          <div key={i} style={{...S.twoBallCell,...(s===null?{opacity:0.3}:{}),...(i>=9?{borderColor:"rgba(201,168,76,0.3)"}:{})}}>
            <div style={{fontSize:"9px", color:C.textDim}}>{i+1}</div>
            <div style={{fontSize:"13px", fontWeight:"bold", color:C.accent, fontFamily:"'DM Mono', monospace"}}>{s??"-"}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── LEADERBOARD ─────────────────────────────────────────────────────────────

function LeaderboardView({ twoBallData, totalGross, totalNet, getHandicap }) {
  const [tab, setTab] = useState("twoball");
  const sorted2b = [...twoBallData].sort((a,b) => a.total - b.total);
  const netList  = [...ALL_PLAYERS].sort((a,b) => totalNet(a)-totalNet(b));
  const grossList= [...ALL_PLAYERS].sort((a,b) => totalGross(a)-totalGross(b));

  return (
    <div>
      <div style={S.chipRow}>
        {[["twoball","🏆 2-Ball"],["net","Net"],["gross","Gross"]].map(([v,l]) => (
          <button key={v} style={{...S.chip,...(tab===v?S.chipActive:{})}} onClick={() => setTab(v)}>{l}</button>
        ))}
      </div>

      {tab === "twoball" && (
        <>
          <div style={S.potBanner}>🏆 2-Ball Pot: $1,500 · 1st $1,250 · 2nd $250</div>
          {sorted2b.map((d,i) => (
            <div key={i} style={{...S.lbRow,...(i===0?S.lbGold:i===1?S.lbSilver:{})}}>
              <span style={S.lbRank}>{i===0?"🥇":i===1?"🥈":`${i+1}.`}</span>
              <div style={S.lbInfo}>
                <div style={S.lbName}>{d.group.time} · {d.group.money}</div>
                <div style={S.lbPlayers}>{d.group.players.join(", ")}</div>
              </div>
              <div style={S.lbRight}>
                <div style={S.lbScore}>{d.total||"—"}</div>
                {i===0&&<div style={S.lbPrize}>$1,250</div>}
                {i===1&&<div style={S.lbPrize}>$250</div>}
              </div>
            </div>
          ))}
        </>
      )}

      {tab === "net" && netList.map((p,i) => (
        <div key={p} style={{...S.lbRow,...(i===0?S.lbGold:{})}}>
          <span style={S.lbRank}>{i===0?"🥇":`${i+1}.`}</span>
          <div style={S.lbInfo}>
            <div style={S.lbName}>{p}</div>
            <div style={S.lbPlayers}>Hdcp {getHandicap(p)}</div>
          </div>
          <div style={S.lbScore}>{totalNet(p)||"—"}</div>
        </div>
      ))}

      {tab === "gross" && (
        <>
          <div style={S.potBanner}>Optional Low Gross: $100</div>
          {grossList.map((p,i) => (
            <div key={p} style={{...S.lbRow,...(i===0?S.lbGold:{})}}>
              <span style={S.lbRank}>{i===0?"🥇":`${i+1}.`}</span>
              <div style={S.lbInfo}><div style={S.lbName}>{p}</div></div>
              <div style={S.lbScore}>{totalGross(p)||"—"}</div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

// ─── SKINS ───────────────────────────────────────────────────────────────────

function SkinsView({ skinData, netScore }) {
  const counts = {};
  ALL_PLAYERS.forEach(p => { counts[p] = 0; });
  let total = 0;
  Object.values(skinData).forEach(s => { if (s.winner) { counts[s.winner]++; total++; } });
  const perSkin = total > 0 ? Math.floor(750/total) : 0;
  const leaders = Object.entries(counts).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]);

  return (
    <div>
      <div style={S.potBanner}>🎯 Skins Pot: $750 · {total} skin{total!==1?"s":""} · ${perSkin}/skin</div>
      <div style={S.rulesCard}>Net skins — validate on NEXT hole · Gimmies outside 2ft if it matters</div>

      {Array(18).fill(null).map((_,h) => {
        const s = skinData[h];
        const isWon  = s?.winner;
        const isTied = s?.tied;
        return (
          <div key={h} style={{...S.skinRow,...(isWon?S.skinWon:isTied?S.skinTied:{})}}>
            <div style={S.skinHoleInfo}>
              <span style={S.skinHoleNum}>H{h+1}</span>
              <span style={S.skinPar}>Par {PAR[h]}</span>
            </div>
            <div style={S.skinResult}>
              {isWon  && <span>🏆 {s.winner} <span style={S.dimText}>(net {s.net}){s.carriedFrom>0?` +${s.carriedFrom} carried`:""}</span></span>}
              {isTied && <span style={{color:"#b86e00"}}>Tied — carries · {s.tied.join(", ")}</span>}
              {!s || s.pending ? <span style={S.dimText}>—</span> : null}
            </div>
          </div>
        );
      })}

      {leaders.length > 0 && (
        <div style={S.card}>
          <div style={S.cardTitle}>SKIN LEADERS</div>
          {leaders.map(([p,c]) => (
            <div key={p} style={S.lbRow}>
              <div style={S.lbInfo}><div style={S.lbName}>{p}</div></div>
              <div style={S.lbRight}>
                <span style={S.lbScore}>{c} skin{c!==1?"s":""}</span>
                <span style={S.lbPrize}>${c*perSkin}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── GREENIES ────────────────────────────────────────────────────────────────

function GreeniesView({ gameState }) {
  const summary = {};
  ALL_PLAYERS.forEach(p => { summary[p] = { wins:0, threePutts:0 }; });

  PAR3_HOLES.forEach(h => {
    ALL_PLAYERS.forEach(p => {
      const k = `${h}_${p}`;
      const d = gameState.greenies?.[k] || {};
      if (d.winner && !d.threePutt) summary[p].wins++;
      if (d.threePutt) summary[p].threePutts++;
    });
  });

  const winners = Object.entries(summary).filter(([,v])=>v.wins>0).sort((a,b)=>b[1].wins-a[1].wins);
  const total   = winners.reduce((a,[,v])=>a+v.wins,0);
  const perG    = total > 0 ? Math.floor(750/total) : 0;

  return (
    <div>
      <div style={S.potBanner}>🏌️ Greenie Pot: $750 · {total} greenie{total!==1?"s":""} · ${perG} each</div>
      <div style={S.rulesCard}>Closest on par 3 · Must 2-putt to collect · Mark w tee + paper + name</div>

      {PAR3_HOLES.map(h => {
        const entries = ALL_PLAYERS.map(p => ({ p, d: gameState.greenies?.[`${h}_${p}`]||{} })).filter(({d})=>d.winner||d.threePutt);
        return (
          <div key={h} style={S.card}>
            <div style={S.cardTitle}>HOLE {h+1} · Par {PAR[h]}</div>
            {entries.length === 0 && <div style={S.dimText}>No marks yet</div>}
            {entries.map(({p,d}) => (
              <div key={p} style={{display:"flex", justifyContent:"space-between", padding:"8px 0", borderBottom:`1px solid ${C.cardBorder}`}}>
                <span style={S.lbName}>{p}</span>
                <span>
                  {d.winner && !d.threePutt && <span style={{color:"#6fcf97"}}>📍 Greenie ✅ ${perG}</span>}
                  {d.winner && d.threePutt  && <span style={{color:"#e57373"}}>📍 Closest but 3-putted ❌</span>}
                  {!d.winner && d.threePutt && <span style={{color:"#e8935a"}}>😬 3-Putt</span>}
                </span>
              </div>
            ))}
          </div>
        );
      })}

      {winners.length > 0 && (
        <div style={S.card}>
          <div style={S.cardTitle}>GREENIE LEADERS</div>
          {winners.map(([p,v]) => (
            <div key={p} style={S.lbRow}>
              <div style={S.lbInfo}>
                <div style={S.lbName}>{p}</div>
                {v.threePutts>0 && <div style={{color:"#e57373", fontSize:"11px"}}>{v.threePutts} three-putt{v.threePutts!==1?"s":""}</div>}
              </div>
              <div style={S.lbRight}>
                <span style={S.lbScore}>{v.wins}</span>
                <span style={S.lbPrize}>${v.wins*perG}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── PACE ────────────────────────────────────────────────────────────────────

function PaceView({ gameState, setPaceStart }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  const paceStart = gameState.paceStart;
  const elapsed   = paceStart ? Math.floor((now - paceStart) / 60000) : null;
  const target    = 220;
  const color     = elapsed===null ? C.textDim : elapsed<=180 ? "#6fcf97" : elapsed<=210 ? "#e8c55a" : "#e57373";

  return (
    <div>
      <div style={{...S.paceHero, borderColor: color}}>
        <div style={S.paceLabel}>ELAPSED TIME</div>
        <div style={{...S.paceClock, color}}>
          {elapsed !== null ? `${Math.floor(elapsed/60)}:${String(elapsed%60).padStart(2,"0")}` : "—:——"}
        </div>
        <div style={S.paceTarget}>Target: 3:40 (220 min)</div>
        {elapsed !== null && (
          <div style={{color, fontSize:"14px", fontWeight:"600", marginTop:"8px"}}>
            {elapsed<=180?"✅ Great pace":elapsed<=210?"⚠️ Watch it":"🚨 Pick it up!"}
            {" · "}{target-elapsed>0?`${target-elapsed}m left`:`${elapsed-target}m over`}
          </div>
        )}
      </div>

      <div style={{padding:"0 12px 16px", display:"flex", gap:"10px"}}>
        {!paceStart
          ? <button style={S.paceBtn} onClick={() => setPaceStart(Date.now())}>▶ Start Round Timer</button>
          : <button style={{...S.paceBtn, background:C.red}} onClick={() => setPaceStart(null)}>⏹ Reset Timer</button>
        }
      </div>

      <div style={S.rulesCard}>
        <b>5-somes — ready golf. You know who you are. 🤫</b><br/>
        Don't slow the course — they did us a favor with early tee times.
      </div>

      <div style={S.card}>
        <div style={S.cardTitle}>TEE TIMES</div>
        {GROUPS.map((g,i) => (
          <div key={i} style={{...S.lbRow, padding:"8px 0"}}>
            <span style={{...S.accentText, width:"52px"}}>{g.time}</span>
            <span style={{...S.dimText, fontSize:"12px", flex:1}}>{g.players.join(", ")}</span>
          </div>
        ))}
      </div>

      <div style={S.rulesCard}>
        <b>Rules Quick-Ref</b><br/>
        💰 $100/pp — money holder collects from group<br/>
        🏌️ Greenies: Par 3s, closest w/ 2-putt required<br/>
        🎯 Skins: Net — validate on next hole<br/>
        🏆 2-Ball: 2 lowest net scores per group per hole<br/>
        ⛳ Gimmies: Only outside 2ft if it matters
      </div>
    </div>
  );
}

// ─── COLORS / STYLES ─────────────────────────────────────────────────────────

const C = {
  bg:         "#0a1628",
  card:       "#112240",
  cardBorder: "#1e3a5f",
  accent:     "#c9a84c",
  accentDim:  "#8a6f30",
  green:      "#2d6a4f",
  red:        "#8b1a1a",
  text:       "#e8e0d0",
  textDim:    "#6a8099",
  white:      "#ffffff",
};

const S = {
  // layout
  shell:    { display:"flex", flexDirection:"column", height:"100dvh", backgroundColor:C.bg, fontFamily:"'DM Sans', sans-serif", color:C.text },
  topBar:   { display:"flex", alignItems:"center", justifyContent:"space-between", padding:"12px 16px", backgroundColor:C.card, borderBottom:`1px solid ${C.cardBorder}`, flexShrink:0 },
  topBarTitle: { color:C.accent, fontSize:"13px", fontWeight:"700", letterSpacing:"3px", fontFamily:"'Playfair Display', serif" },
  homeBtn:  { background:"none", border:"none", color:C.textDim, fontSize:"20px", cursor:"pointer", padding:"4px 8px" },
  dot:      { display:"inline-block", width:"7px", height:"7px", borderRadius:"50%", flexShrink:0 },
  scrollArea: { flex:1, overflowY:"auto", paddingBottom:"80px" },
  bottomNav: { display:"flex", borderTop:`1px solid ${C.cardBorder}`, backgroundColor:C.card, flexShrink:0 },
  navTab:   { flex:1, display:"flex", flexDirection:"column", alignItems:"center", padding:"8px 4px", background:"none", border:"none", color:C.textDim, cursor:"pointer", fontSize:"10px", gap:"2px" },
  navTabActive: { color:C.accent },
  navIcon:  { fontSize:"18px" },
  navLabel: { fontSize:"10px", letterSpacing:"0.5px" },

  // home
  homeWrap:  { minHeight:"100dvh", backgroundColor:C.bg, display:"flex", flexDirection:"column", alignItems:"center", padding:"0 0 40px", position:"relative", overflow:"hidden" },
  homeBg:    { position:"absolute", top:0, left:0, right:0, height:"400px", background:`radial-gradient(ellipse at 50% -10%, rgba(201,168,76,0.18) 0%, transparent 65%)`, pointerEvents:"none" },
  homeInner: { position:"relative", zIndex:1, width:"100%", maxWidth:"480px", padding:"0 20px", textAlign:"center" },
  homeBadge: { marginTop:"36px", display:"inline-block", border:`1px solid ${C.accentDim}`, color:C.accentDim, fontSize:"10px", letterSpacing:"4px", padding:"6px 18px", borderRadius:"2px" },
  homeTitle: { fontSize:"72px", fontWeight:"900", color:C.white, margin:"10px 0 4px", letterSpacing:"-3px", lineHeight:0.95, fontFamily:"'Playfair Display', serif", textShadow:`0 0 60px rgba(201,168,76,0.25)` },
  homeSub:   { color:C.textDim, fontSize:"13px", letterSpacing:"1px", marginBottom:"8px" },
  potRow:    { display:"flex", gap:"8px", justifyContent:"center", margin:"16px 0 20px" },
  potCard:   { flex:1, background:C.card, border:`1px solid ${C.cardBorder}`, borderRadius:"10px", padding:"14px 6px" },
  potIcon:   { fontSize:"20px", marginBottom:"4px" },
  potAmt:    { color:C.accent, fontSize:"17px", fontWeight:"bold", fontFamily:"'DM Mono', monospace" },
  potLabel:  { color:C.textDim, fontSize:"10px", marginTop:"3px", letterSpacing:"0.5px" },
  primaryBtn:  { display:"block", width:"100%", padding:"15px", backgroundColor:C.accent, color:"#000", border:"none", borderRadius:"8px", fontSize:"15px", fontWeight:"700", cursor:"pointer", marginBottom:"10px", letterSpacing:"0.5px" },
  secondaryBtn:{ display:"block", width:"100%", padding:"15px", backgroundColor:"transparent", color:C.accent, border:`1px solid ${C.accent}`, borderRadius:"8px", fontSize:"15px", fontWeight:"600", cursor:"pointer", marginBottom:"14px" },
  homeGrid:  { display:"grid", gridTemplateColumns:"1fr 1fr", gap:"8px", marginBottom:"16px" },
  homeGridBtn: { padding:"12px", backgroundColor:C.card, color:C.text, border:`1px solid ${C.cardBorder}`, borderRadius:"8px", fontSize:"13px", cursor:"pointer" },
  homeNote:  { color:C.textDim, fontSize:"11px", lineHeight:"1.7" },

  // setup
  setupGroup: { margin:"12px", background:C.card, border:`1px solid ${C.cardBorder}`, borderRadius:"10px", overflow:"hidden" },
  setupGroupHeader: { display:"flex", justifyContent:"space-between", alignItems:"center", padding:"10px 14px", background:"rgba(201,168,76,0.06)", borderBottom:`1px solid ${C.cardBorder}` },
  hdcpRow:   { display:"flex", alignItems:"center", justifyContent:"space-between", padding:"10px 14px", borderBottom:`1px solid rgba(30,58,95,0.4)` },
  hdcpName:  { color:C.text, fontSize:"14px", flex:1 },
  hdcpControls: { display:"flex", alignItems:"center", gap:"6px" },
  hdcpInput: { width:"52px", padding:"7px", background:"#0e1e38", border:`1px solid ${C.cardBorder}`, borderRadius:"6px", color:C.white, fontSize:"15px", textAlign:"center", outline:"none", fontFamily:"'DM Mono', monospace" },
  smallBtn:  { width:"32px", height:"32px", background:"#1a2f4f", border:`1px solid ${C.cardBorder}`, borderRadius:"6px", color:C.white, fontSize:"16px", cursor:"pointer" },

  // chips
  chipRow:   { display:"flex", overflowX:"auto", padding:"10px 12px", gap:"6px" },
  chip:      { flex:"0 0 auto", padding:"7px 14px", background:C.card, border:`1px solid ${C.cardBorder}`, borderRadius:"20px", color:C.textDim, fontSize:"12px", cursor:"pointer", whiteSpace:"nowrap" },
  chipActive:{ backgroundColor:C.accent, color:"#000", borderColor:C.accent, fontWeight:"700" },

  // hole chips
  holeChipRow: { display:"flex", overflowX:"auto", padding:"4px 12px 10px", gap:"4px" },
  holeChip:  { flex:"0 0 auto", width:"32px", height:"32px", background:C.card, border:`1px solid ${C.cardBorder}`, borderRadius:"50%", color:C.textDim, fontSize:"12px", cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center" },
  holeChipActive: { background:C.accent, color:"#000", borderColor:C.accent, fontWeight:"bold" },
  holeChipPar3: { borderColor:"rgba(201,168,76,0.5)" },

  // hole card
  holeCard:  { margin:"0 12px 10px", background:C.card, border:`1px solid ${C.cardBorder}`, borderRadius:"10px", overflow:"hidden" },
  holeCardTop: { display:"flex", alignItems:"center", justifyContent:"space-between", padding:"10px 14px", background:"rgba(201,168,76,0.07)", borderBottom:`1px solid ${C.cardBorder}` },
  holeNumText: { color:C.white, fontSize:"15px", fontWeight:"bold", fontFamily:"'Playfair Display', serif", marginRight:"8px" },
  holeMetaText: { color:C.textDim, fontSize:"12px" },
  greeniePill: { color:C.accent, fontSize:"11px", background:"rgba(201,168,76,0.12)", padding:"3px 10px", borderRadius:"12px", border:`1px solid ${C.accentDim}` },
  playerEntry: { padding:"12px 14px", borderBottom:`1px solid rgba(30,58,95,0.5)` },
  playerMeta: { display:"flex", justifyContent:"space-between", marginBottom:"8px" },
  playerNameText: { color:C.white, fontSize:"14px", fontWeight:"600" },
  playerHdcpText: { color:C.textDim, fontSize:"11px" },
  scoreRow:  { display:"flex", alignItems:"center", gap:"8px" },
  adjBtn:    { width:"36px", height:"38px", background:"#1a2f4f", border:`1px solid ${C.cardBorder}`, borderRadius:"6px", color:C.white, fontSize:"20px", cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 },
  grossInput: { width:"54px", height:"42px", background:"#0a1628", border:`1px solid ${C.accent}55`, borderRadius:"6px", color:C.white, fontSize:"22px", fontWeight:"bold", textAlign:"center", outline:"none", fontFamily:"'DM Mono', monospace" },
  netPill:   { padding:"4px 8px", borderRadius:"10px", fontSize:"12px", fontWeight:"600", fontFamily:"'DM Mono', monospace", marginLeft:"4px" },
  greenieActions: { display:"flex", gap:"8px", marginTop:"8px" },
  greenieActionBtn: { flex:1, padding:"7px", background:"rgba(30,58,95,0.4)", border:`1px solid ${C.cardBorder}`, borderRadius:"6px", color:C.textDim, fontSize:"12px", cursor:"pointer" },
  greenieWin: { background:"rgba(45,106,79,0.3)", borderColor:"#2d6a4f", color:"#6fcf97" },
  greeniePutt:{ background:"rgba(139,26,26,0.25)", borderColor:C.red, color:"#e57373" },

  // info bars
  infoBar:  { margin:"0 12px 8px", padding:"8px 12px", background:C.card, border:`1px solid ${C.cardBorder}`, borderRadius:"6px", color:C.textDim, fontSize:"12px" },
  potBanner: { margin:"10px 12px", padding:"10px 14px", background:"rgba(201,168,76,0.1)", border:`1px solid ${C.accentDim}`, borderRadius:"8px", color:C.accent, fontSize:"13px", fontWeight:"500" },
  rulesCard: { margin:"8px 12px", padding:"12px 14px", background:"rgba(30,58,95,0.25)", border:`1px solid ${C.cardBorder}`, borderRadius:"8px", color:C.textDim, fontSize:"12px", lineHeight:"1.8" },

  // generic card
  card:      { margin:"8px 12px", background:C.card, border:`1px solid ${C.cardBorder}`, borderRadius:"10px", padding:"12px 14px" },
  cardTitle: { color:C.accent, fontSize:"11px", letterSpacing:"2px", textTransform:"uppercase", marginBottom:"10px", fontFamily:"'DM Mono', monospace" },

  // table
  thCell:    { color:C.textDim, fontSize:"10px", textTransform:"uppercase", letterSpacing:"0.5px", padding:"4px 6px", borderBottom:`1px solid ${C.cardBorder}` },
  tdCell:    { color:C.textDim, fontSize:"13px", padding:"6px 6px", borderBottom:`1px solid rgba(30,58,95,0.3)`, textAlign:"center" },

  // 2ball
  twoBallCell: { width:"36px", height:"42px", background:"#0e1e38", border:`1px solid ${C.cardBorder}`, borderRadius:"4px", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center" },

  // leaderboard
  lbRow:     { display:"flex", alignItems:"center", gap:"10px", padding:"12px 16px", borderBottom:`1px solid rgba(30,58,95,0.3)`, margin:"0 0" },
  lbGold:    { background:"rgba(201,168,76,0.08)" },
  lbSilver:  { background:"rgba(140,140,160,0.06)" },
  lbRank:    { fontSize:"16px", width:"28px", flexShrink:0 },
  lbInfo:    { flex:1 },
  lbName:    { color:C.text, fontSize:"14px", fontWeight:"600" },
  lbPlayers: { color:C.textDim, fontSize:"11px", marginTop:"2px" },
  lbRight:   { display:"flex", flexDirection:"column", alignItems:"flex-end", gap:"2px" },
  lbScore:   { color:C.white, fontSize:"18px", fontWeight:"bold", fontFamily:"'DM Mono', monospace" },
  lbPrize:   { color:C.accent, fontSize:"12px", fontWeight:"600" },

  // skins
  skinRow:   { display:"flex", alignItems:"center", gap:"8px", padding:"10px 16px", borderBottom:`1px solid rgba(30,58,95,0.25)` },
  skinWon:   { background:"rgba(45,106,79,0.1)" },
  skinTied:  { background:"rgba(184,110,0,0.08)" },
  skinHoleInfo: { width:"56px", flexShrink:0 },
  skinHoleNum: { color:C.textDim, fontSize:"12px", display:"block" },
  skinPar:   { color:C.accentDim, fontSize:"11px" },
  skinResult:{ flex:1, color:C.text, fontSize:"13px" },

  // pace
  paceHero:  { margin:"16px 12px", background:C.card, border:"2px solid", borderRadius:"14px", padding:"28px 20px", textAlign:"center" },
  paceLabel: { color:C.textDim, fontSize:"10px", letterSpacing:"3px", textTransform:"uppercase" },
  paceClock: { fontSize:"60px", fontWeight:"bold", fontFamily:"'DM Mono', monospace", margin:"8px 0 4px", letterSpacing:"-2px" },
  paceTarget:{ color:C.textDim, fontSize:"13px" },
  paceBtn:   { flex:1, padding:"14px", backgroundColor:C.green, color:"#fff", border:"none", borderRadius:"8px", fontSize:"15px", fontWeight:"600", cursor:"pointer" },

  // util
  accentText: { color:C.accent, fontSize:"13px", fontWeight:"600" },
  dimText:    { color:C.textDim, fontSize:"12px" },

  // loading
  loading:     { height:"100dvh", display:"flex", alignItems:"center", justifyContent:"center", backgroundColor:C.bg },
  loadingInner:{ textAlign:"center" },
  loadingIcon: { fontSize:"48px", marginBottom:"16px" },
  loadingText: { color:C.textDim, fontSize:"14px", letterSpacing:"2px" },
};
