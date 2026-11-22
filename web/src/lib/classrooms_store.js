import { api, session } from "./api.js";

// Hybrid classrooms store: uses backend `/api/classrooms` when available, and seamlessly falls back
// to workspace-scoped localStorage if the remote server hasn't deployed classrooms yet or is offline.
const PREFIX = "nabrah.rooms.v1.";
const MAP_PREFIX = "nabrah.roommap.v1.";

function scope() {
  const s = session.get();
  return s ? `${s.ws || "real"}:${s.email || "u"}` : "anon";
}

function readLocalRooms() {
  try {
    const raw = localStorage.getItem(PREFIX + scope());
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  const isDemo = (session.get() || {}).ws === "demo";
  return isDemo ? [{ id: 1, name: "الثاني أ", grade: "الثاني", created_at: 0 }] : [];
}

function writeLocalRooms(rooms) {
  try { localStorage.setItem(PREFIX + scope(), JSON.stringify(rooms)); } catch { /* ignore */ }
}

function readLocalMap() {
  try { return JSON.parse(localStorage.getItem(MAP_PREFIX + scope()) || "{}"); } catch { return {}; }
}

function writeLocalMap(m) {
  try { localStorage.setItem(MAP_PREFIX + scope(), JSON.stringify(m)); } catch { /* ignore */ }
}

export function clearLocalRooms() {
  try {
    localStorage.removeItem(PREFIX + scope());
    localStorage.removeItem(MAP_PREFIX + scope());
  } catch { /* ignore */ }
}

export function assignLocalStudentRoom(code, classroomId) {
  if (!code) return;
  const m = readLocalMap();
  if (classroomId == null || classroomId === "") delete m[code];
  else m[code] = Number(classroomId);
  writeLocalMap(m);
}

export function mergeStudentsWithRooms(students, rooms) {
  const list = students || [];
  const roomList = rooms || [];
  const byId = new Map(roomList.map((r) => [Number(r.id), r]));
  const localMap = readLocalMap();
  const isDemo = (session.get() || {}).ws === "demo";
  const defaultDemoId = isDemo && roomList.length ? Number(roomList[0].id) : null;

  return list.map((s) => {
    let cid = s.classroom_id != null ? Number(s.classroom_id) : (localMap[s.code] != null ? Number(localMap[s.code]) : null);
    if (cid == null && isDemo && /^c[1-4]$/.test(s.code || "") && defaultDemoId != null) cid = defaultDemoId;
    const room = cid != null ? byId.get(cid) : null;
    return {
      ...s,
      classroom_id: room ? room.id : (s.classroom_id ?? null),
      classroom_name: room ? room.name : (s.classroom_name || ""),
    };
  });
}

export async function fetchClassrooms() {
  try {
    const r = await api("/api/classrooms");
    if (r && Array.isArray(r.classrooms)) {
      writeLocalRooms(r.classrooms);
      return r.classrooms;
    }
  } catch { /* fallback to local */ }
  return readLocalRooms();
}

export function peekClassrooms() {
  return readLocalRooms();
}

export async function addClassroom(name, grade) {
  const cleanName = name.trim();
  if (!cleanName) throw new Error("اسم الصف مطلوب");
  try {
    const r = await api("/api/classrooms", { method: "POST", body: { name: cleanName, grade } });
    if (r && Array.isArray(r.classrooms)) {
      writeLocalRooms(r.classrooms);
      return r.classrooms;
    }
  } catch (e) {
    if (e.status && e.status !== 404 && e.status !== 405) throw e;
  }
  const cur = readLocalRooms();
  const nextId = cur.reduce((mx, x) => Math.max(mx, Number(x.id) || 0), 0) + 1;
  const next = [...cur, { id: nextId, name: cleanName, grade, created_at: Math.floor(Date.now() / 1000) }];
  writeLocalRooms(next);
  return next;
}

export async function removeClassroom(id) {
  const numId = Number(id);
  try {
    const r = await api(`/api/classrooms/${numId}`, { method: "DELETE" });
    if (r && Array.isArray(r.classrooms)) {
      writeLocalRooms(r.classrooms);
      return r.classrooms;
    }
  } catch (e) {
    if (e.status && e.status !== 404 && e.status !== 405) throw e;
  }
  const next = readLocalRooms().filter((c) => Number(c.id) !== numId);
  writeLocalRooms(next);
  const m = readLocalMap();
  Object.keys(m).forEach((k) => { if (Number(m[k]) === numId) delete m[k]; });
  writeLocalMap(m);
  return next;
}
