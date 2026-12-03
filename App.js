import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Platform, Modal, StatusBar, AppState, Linking, Share } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Ionicons } from '@expo/vector-icons';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowAlert: true, shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/* ---------- helpers ---------- */
const JOURS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
const JOURS_L = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const pad = (n) => String(n).padStart(2, '0');
const ds = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const validT = (t) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t);
const normT = (t) => { const [h, m] = t.split(':'); return pad(+h) + ':' + m; };
const hh = (t) => (t ? t.replace(':', 'h') : '');
const ICONS = { RDV: '📌', Appel: '📞', Visite: '📍', Mariage: '💒', Autre: '🗓️' };
const BASE_TYPES = Object.keys(ICONS);
const ic = (t) => ICONS[t] || '🗓️';
const REMINDS = [[0, 'Aucun'], [30, '30 min avant'], [60, '1 h avant'], [1440, '1 jour avant']];
const fmtDate = (k) => { const [y, m, d] = k.split('-').map(Number); const x = new Date(y, m - 1, d); return JOURS[x.getDay()] + ' ' + d + ' ' + MOIS[m - 1]; };
const line = (x) => (x.time ? hh(x.time) + '  ' : '') + (x.ev ? ic(x.ev.type) + ' ' : '') + x.title + (x.ev && x.ev.place ? ' · ' + x.ev.place : '');

const SEED = [
  { id: 't1', title: 'Réveil + petit-déj', time: '05:30', days: [1, 2, 3, 4, 5] },
  { id: 't2', title: 'Douche', time: '05:45', days: [1, 2, 3, 4, 5] },
  { id: 't3', title: 'Déjeuner à emporter', time: '', days: [1, 2, 3, 4, 5] },
  { id: 't4', title: 'Retour', time: '18:00', days: [1, 2, 3, 4, 5] },
  { id: 't5', title: 'Petit-déj', time: '06:00', days: [6] },
  { id: 't6', title: 'Douche', time: '06:30', days: [6] },
  { id: 't7', title: 'Petit-déj', time: '05:45', days: [0] },
  { id: 't8', title: 'Douche', time: '06:00', days: [0] },
];

// Tâches d'une date = planning hebdo + exceptions de cette date
function dayItems(d, tasks, exc, events = []) {
  const k = ds(d);
  const ex = exc.filter((e) => e.date === k);
  const out = tasks
    .filter((t) => t.days.includes(d.getDay()))
    .map((t) => {
      const e = ex.find((x) => x.taskId === t.id);
      if (e && e.type === 'skip') return null;
      if (e && e.type === 'change') return { ...t, time: e.time || t.time, title: e.title || t.title, exc: true };
      return t;
    })
    .filter(Boolean);
  ex.filter((e) => e.type === 'add').forEach((e) => out.push({ id: e.id, title: e.title, time: e.time, exc: true }));
  events.filter((e) => e.date === k).forEach((e) => out.push({ id: e.id, title: e.title, time: e.time, ev: e }));
  return out.sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
}

// Fenêtre de programmation : 30 jours de récap, 30 rappels max (iOS limite à 64 notifications en attente)
const RECAP_DAYS = 30;
const MAX_EV = 30;

// Programme le récap du matin pour les 30 prochains jours (exceptions incluses).
// Retourne 'ok', 'denied' (permission refusée) ou 'error'.
async function schedule(tasks, exc, recap, events = []) {
  try {
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== 'granted') return 'denied';
    if (Platform.OS === 'android')
      await Notifications.setNotificationChannelAsync('recap', { name: 'Récap du matin', importance: Notifications.AndroidImportance.HIGH });
    await Notifications.cancelAllScheduledNotificationsAsync();
    const [h, m] = recap.split(':').map(Number);
    const now = new Date();
    for (let i = 0; i < RECAP_DAYS; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, h, m);
      if (d <= now) continue;
      const items = dayItems(d, tasks, exc, events);
      const body = items.length ? items.map(line).join('\n') : 'Rien de prévu aujourd’hui';
      await Notifications.scheduleNotificationAsync({
        content: { title: 'Planning · ' + JOURS_L[d.getDay()], body },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: d, channelId: 'recap' },
      });
    }
    let n = 0;
    for (const e of events) {
      if (!e.remind || !e.time || n >= MAX_EV) continue;
      const [y, mo, da] = e.date.split('-').map(Number);
      const [eh, em] = e.time.split(':').map(Number);
      const at = new Date(y, mo - 1, da, eh, em - e.remind);
      if (at <= now) continue;
      n++;
      await Notifications.scheduleNotificationAsync({
        content: { title: ic(e.type) + ' ' + e.title, body: hh(e.time) + (e.place ? ' · ' + e.place : '') },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: 'recap' },
      });
    }
    return 'ok';
  } catch (e) {
    return 'error';
  }
}

/* ---------- petits composants ---------- */
const Chip = ({ on, label, onPress, onLong }) => (
  <TouchableOpacity onPress={onPress} onLongPress={onLong} style={[s.chip, on && s.chipOn]}>
    <Text style={[s.chipT, on && { color: '#fff' }]}>{label}</Text>
  </TouchableOpacity>
);
const Btn = ({ label, onPress, ghost, disabled, danger }) => (
  <TouchableOpacity disabled={disabled} onPress={onPress} style={[s.btn, ghost && s.btnGhost, danger && { backgroundColor: '#7a2d26' }, disabled && { opacity: 0.4 }]}>
    <Text style={s.btnT}>{label}</Text>
  </TouchableOpacity>
);

function TaskModal({ task, onSave, onDelete, onClose }) {
  const [title, setTitle] = useState(task ? task.title : '');
  const [time, setTime] = useState(task ? task.time : '');
  const [days, setDays] = useState(task ? task.days : [1, 2, 3, 4, 5]);
  const ok = title.trim() && (time === '' || validT(time)) && days.length > 0;
  return (
    <Modal animationType="slide" transparent onRequestClose={onClose}>
      <View style={s.ov}><View style={[s.sheet, { paddingBottom: 64 }]}>
        <Text style={s.h2}>{task ? 'Modifier la tâche' : 'Nouvelle tâche'}</Text>
        <TextInput style={s.in} placeholder="Titre" placeholderTextColor="#888" value={title} onChangeText={setTitle} />
        <TextInput style={s.in} placeholder="Heure (ex : 05:30) — vide = sans heure" placeholderTextColor="#888" value={time} onChangeText={setTime} keyboardType="numbers-and-punctuation" />
        <View style={s.row}>
          {ORDER.map((d) => <Chip key={d} label={JOURS[d]} on={days.includes(d)} onPress={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])} />)}
        </View>
        <Btn label="Enregistrer" disabled={!ok} onPress={() => onSave({ id: task ? task.id : 't' + Date.now(), title: title.trim(), time: time ? normT(time) : '', days })} />
        {task && <Btn label="Supprimer" danger onPress={() => onDelete(task.id)} />}
        <Btn label="Annuler" ghost onPress={onClose} />
      </View></View>
    </Modal>
  );
}

function ExcModal({ date, tasks, exc, setExc, onClose }) {
  const k = ds(date);
  const base = tasks.filter((t) => t.days.includes(date.getDay()));
  const [mode, setMode] = useState('skip');
  const [sel, setSel] = useState(base[0] ? base[0].id : null);
  const [time, setTime] = useState('');
  const [title, setTitle] = useState('');
  const mine = exc.filter((e) => e.date === k);
  const timeOk = time === '' || validT(time);
  const ok = mode === 'add' ? title.trim() && timeOk : mode === 'skip' ? !!sel : sel && timeOk && (time || title.trim());
  const save = () => {
    const e = mode === 'add'
      ? { id: 'e' + Date.now(), date: k, type: 'add', title: title.trim(), time: time ? normT(time) : '' }
      : { id: 'e' + Date.now(), date: k, type: mode, taskId: sel, time: mode === 'change' && time ? normT(time) : '', title: mode === 'change' ? title.trim() : '' };
    setExc([...exc.filter((x) => !(mode !== 'add' && x.date === k && x.taskId === sel)), e]);
    onClose();
  };
  const desc = (e) => {
    const t = tasks.find((x) => x.id === e.taskId);
    if (e.type === 'add') return `Ajout : ${hh(e.time)} ${e.title}`;
    if (e.type === 'skip') return `Annulé : ${t ? t.title : '?'}`;
    return `Modifié : ${t ? t.title : '?'} → ${hh(e.time)} ${e.title}`;
  };
  return (
    <Modal animationType="slide" transparent onRequestClose={onClose}>
      <View style={s.ov}><ScrollView style={s.sheet} contentContainerStyle={{ paddingBottom: 64 }}>
        <Text style={s.h2}>Exception · {JOURS[date.getDay()]} {date.getDate()} {MOIS[date.getMonth()]}</Text>
        {mine.map((e) => (
          <View key={e.id} style={[s.row, { justifyContent: 'space-between', marginBottom: 6 }]}>
            <Text style={[s.mut, { flex: 1 }]}>{desc(e)}</Text>
            <TouchableOpacity onPress={() => setExc(exc.filter((x) => x.id !== e.id))}><Text style={{ color: '#ef6b5b', fontSize: 18 }}>✕</Text></TouchableOpacity>
          </View>
        ))}
        <View style={s.row}>
          <Chip label="Annuler" on={mode === 'skip'} onPress={() => setMode('skip')} />
          <Chip label="Changer" on={mode === 'change'} onPress={() => setMode('change')} />
          <Chip label="Ajouter" on={mode === 'add'} onPress={() => setMode('add')} />
        </View>
        {mode !== 'add' && (
          <View style={s.row}>{base.map((t) => <Chip key={t.id} label={t.title} on={sel === t.id} onPress={() => setSel(t.id)} />)}</View>
        )}
        {mode !== 'skip' && (
          <>
            <TextInput style={s.in} placeholder={mode === 'change' ? 'Nouveau titre (optionnel)' : 'Titre'} placeholderTextColor="#888" value={title} onChangeText={setTitle} />
            <TextInput style={s.in} placeholder="Heure (ex : 07:15)" placeholderTextColor="#888" value={time} onChangeText={setTime} keyboardType="numbers-and-punctuation" />
          </>
        )}
        <Btn label="Valider" disabled={!ok} onPress={save} />
        <Btn label="Fermer" ghost onPress={onClose} />
      </ScrollView></View>
    </Modal>
  );
}

function EventModal({ ev, defDate, onSave, onDelete, onClose, onAddType, onDelType }) {
  const [adding, setAdding] = useState(false);
  const [nn, setNn] = useState('');
  const [ni, setNi] = useState('');
  const [title, setTitle] = useState(ev ? ev.title : '');
  const [type, setType] = useState(ev ? ev.type : 'RDV');
  const [date, setDate] = useState(ev ? ev.date : ds(defDate));
  const [time, setTime] = useState(ev ? ev.time : '');
  const [place, setPlace] = useState(ev ? ev.place : '');
  const [note, setNote] = useState(ev ? ev.note : '');
  const [remind, setRemind] = useState(ev ? ev.remind : 60);
  const dOk = /^\d{4}-\d{2}-\d{2}$/.test(date) && !isNaN(new Date(date).getTime());
  const ok = title.trim() && dOk && (time === '' || validT(time));
  return (
    <Modal animationType="slide" transparent onRequestClose={onClose}>
      <View style={s.ov}><ScrollView style={s.sheet} contentContainerStyle={{ paddingBottom: 64 }}>
        <Text style={s.h2}>{ev ? 'Modifier l’événement' : 'Nouvel événement'}</Text>
        <View style={s.row}>
          {Object.keys(ICONS).map((t) => <Chip key={t} label={ic(t) + ' ' + t} on={type === t} onPress={() => setType(t)} onLong={BASE_TYPES.includes(t) ? undefined : () => { onDelType(t); if (type === t) setType('Autre'); }} />)}
          <Chip label="＋ Type" on={adding} onPress={() => setAdding(!adding)} />
        </View>
        {adding && (
          <View style={s.row}>
            <TextInput style={[s.in, { width: 64 }]} placeholder="😀" placeholderTextColor="#888" value={ni} onChangeText={setNi} maxLength={4} />
            <TextInput style={[s.in, { flex: 1 }]} placeholder="Nom du type (ex : Sport)" placeholderTextColor="#888" value={nn} onChangeText={setNn} />
            <Btn label="OK" disabled={!nn.trim()} onPress={() => { const name = nn.trim(); onAddType(name, ni.trim() || '🏷️'); setType(name); setNn(''); setNi(''); setAdding(false); }} />
          </View>
        )}
        <Text style={[s.mut, { marginBottom: 8, fontSize: 12 }]}>Appui long sur un type perso pour le supprimer.</Text>
        <TextInput style={s.in} placeholder="Titre (ex : Mariage de Tojo)" placeholderTextColor="#888" value={title} onChangeText={setTitle} />
        <TextInput style={s.in} placeholder="Date (AAAA-MM-JJ)" placeholderTextColor="#888" value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" />
        <TextInput style={s.in} placeholder="Heure (ex : 14:30) — optionnel" placeholderTextColor="#888" value={time} onChangeText={setTime} keyboardType="numbers-and-punctuation" />
        <TextInput style={s.in} placeholder="Lieu — optionnel" placeholderTextColor="#888" value={place} onChangeText={setPlace} />
        <TextInput style={s.in} placeholder="Note — optionnel" placeholderTextColor="#888" value={note} onChangeText={setNote} />
        <Text style={[s.mut, { marginBottom: 6 }]}>Rappel (si une heure est donnée)</Text>
        <View style={s.row}>{REMINDS.map(([m, l]) => <Chip key={m} label={l} on={remind === m} onPress={() => setRemind(m)} />)}</View>
        <Btn label="Enregistrer" disabled={!ok} onPress={() => onSave({ id: ev ? ev.id : 'v' + Date.now(), title: title.trim(), type, date, time: time ? normT(time) : '', place: place.trim(), note: note.trim(), remind: time ? remind : 0 })} />
        {ev && <Btn label="Supprimer" danger onPress={() => onDelete(ev.id)} />}
        <Btn label="Annuler" ghost onPress={onClose} />
      </ScrollView></View>
    </Modal>
  );
}

function DayList({ date, tasks, exc, events, done, toggle, onExc, onEv, onEditEv, checkable }) {
  const items = dayItems(date, tasks, exc, events);
  const k = ds(date);
  const dn = done[k] || [];
  return (
    <View>
      {items.length === 0 && <Text style={[s.mut, { marginVertical: 12 }]}>Rien de prévu.</Text>}
      {items.map((it) => (
        <TouchableOpacity key={it.id} disabled={!checkable && !it.ev} onPress={() => (it.ev ? onEditEv(it.ev) : toggle(k, it.id))} style={[s.card, it.ev && s.cardEv, !it.ev && dn.includes(it.id) && { opacity: 0.5 }]}>
          {checkable && !it.ev && <Text style={s.box}>{dn.includes(it.id) ? '☑' : '☐'}</Text>}
          {it.ev && <Text style={{ fontSize: 20 }}>{ic(it.ev.type)}</Text>}
          <Text style={s.time}>{it.time ? hh(it.time) : '—'}</Text>
          <View style={{ flex: 1 }}>
            <Text style={[s.title, !it.ev && dn.includes(it.id) && { textDecorationLine: 'line-through' }]}>{it.title}</Text>
            {it.ev && it.ev.place ? <Text style={s.mut}>{it.ev.place}</Text> : null}
          </View>
          {it.exc && !it.ev && <Text style={s.badge}>exception</Text>}
        </TouchableOpacity>
      ))}
      <Btn ghost label="＋ Événement" onPress={onEv} />
      <Btn ghost label="＋ Exception pour ce jour" onPress={onExc} />
    </View>
  );
}

/* ---------- app ---------- */
export default function App() {
  const [ready, setReady] = useState(false);
  const [tasks, setTasks] = useState(SEED);
  const [exc, setExc] = useState([]);
  const [events, setEvents] = useState([]);
  const [types, setTypes] = useState({});
  const [done, setDone] = useState({});
  const [recap, setRecap] = useState('05:00');
  const [tab, setTab] = useState('today');
  const [modal, setModal] = useState(null);
  const [wd, setWd] = useState(new Date().getDay());
  const [off, setOff] = useState(0);
  const [sel, setSel] = useState(new Date());
  const [recapIn, setRecapIn] = useState('05:00');
  const [notifState, setNotifState] = useState('');
  const [backupText, setBackupText] = useState('');
  const [backupMsg, setBackupMsg] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const r = await AsyncStorage.getItem('planning:v1');
        if (r) { const o = JSON.parse(r); setTasks(o.tasks); setExc(o.exc || []); setEvents(o.events || []); Object.assign(ICONS, o.types || {}); setTypes(o.types || {}); setDone(o.done || {}); setRecap(o.recap || '05:00'); setRecapIn(o.recap || '05:00'); }
      } catch (e) {}
      setReady(true);
    })();
  }, []);
  useEffect(() => { if (ready) AsyncStorage.setItem('planning:v1', JSON.stringify({ v: 1, tasks, exc, events, types, done, recap })).catch(() => {}); }, [ready, tasks, exc, events, types, done, recap]);
  // Reprogramme à chaque modification...
  useEffect(() => { if (ready) schedule(tasks, exc, recap, events).then(setNotifState); }, [ready, tasks, exc, events, recap]);
  // ...et à chaque retour au premier plan (la fenêtre glisse même si l'app reste ouverte longtemps)
  useEffect(() => {
    if (!ready) return;
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') schedule(tasks, exc, recap, events).then(setNotifState);
    });
    return () => sub.remove();
  }, [ready, tasks, exc, events, recap]);

  const exportBackup = async () => {
    try {
      await Share.share({ message: JSON.stringify({ planningBackup: 1, tasks, exc, events, types, done, recap }), title: 'Sauvegarde Mon planning' });
    } catch (e) {
      setBackupMsg('Export impossible.');
    }
  };
  const importBackup = () => {
    try {
      const o = JSON.parse(backupText);
      if (o.planningBackup !== 1 || !Array.isArray(o.tasks) || !Array.isArray(o.events)) throw new Error('format');
      setTasks(o.tasks);
      setExc(Array.isArray(o.exc) ? o.exc : []);
      setEvents(o.events);
      Object.assign(ICONS, o.types || {});
      setTypes(o.types || {});
      setDone(o.done || {});
      if (o.recap && validT(o.recap)) { setRecap(normT(o.recap)); setRecapIn(normT(o.recap)); }
      setBackupText('');
      setBackupMsg('Sauvegarde restaurée.');
    } catch (e) {
      setBackupMsg('Texte invalide : colle exactement la sauvegarde exportée.');
    }
  };

  const toggle = (k, id) => { const a = done[k] || []; setDone({ ...done, [k]: a.includes(id) ? a.filter((x) => x !== id) : [...a, id] }); };
  const saveTask = (t) => { setTasks(tasks.some((x) => x.id === t.id) ? tasks.map((x) => (x.id === t.id ? t : x)) : [...tasks, t]); setModal(null); };
  const saveEvent = (e) => { setEvents(events.some((x) => x.id === e.id) ? events.map((x) => (x.id === e.id ? e : x)) : [...events, e]); setModal(null); };
  const delEvent = (id) => { setEvents(events.filter((e) => e.id !== id)); setModal(null); };
  const addType = (name, icon) => { ICONS[name] = icon; setTypes({ ...types, [name]: icon }); };
  const delType = (name) => { delete ICONS[name]; const t = { ...types }; delete t[name]; setTypes(t); };
  const delTask = (id) => { setTasks(tasks.filter((t) => t.id !== id)); setExc(exc.filter((e) => e.taskId !== id)); setModal(null); };

  const today = new Date();
  const todayK = ds(today);
  const upcoming = events.filter((e) => e.date >= todayK).sort((a, b) => (a.date + (a.time || '99')).localeCompare(b.date + (b.time || '99')));
  const base = new Date(today.getFullYear(), today.getMonth() + off, 1);
  const first = (base.getDay() + 6) % 7;
  const nDays = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: nDays }, (_, i) => new Date(base.getFullYear(), base.getMonth(), i + 1))];

  if (!ready) return <View style={s.root} />;
  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 30 }}>
        {tab === 'today' && (
          <>
            <Text style={s.h1}>{JOURS_L[today.getDay()]} {today.getDate()} {MOIS[today.getMonth()]}</Text>
            <DayList date={today} tasks={tasks} exc={exc} events={events} done={done} toggle={toggle} checkable onExc={() => setModal({ t: 'exc', date: today })} onEv={() => setModal({ t: 'ev', defDate: today })} onEditEv={(ev) => setModal({ t: 'ev', ev })} />
          </>
        )}
        {tab === 'week' && (
          <>
            <Text style={s.h1}>Planning hebdo</Text>
            <View style={s.row}>{ORDER.map((d) => <Chip key={d} label={JOURS[d]} on={wd === d} onPress={() => setWd(d)} />)}</View>
            {tasks.filter((t) => t.days.includes(wd)).sort((a, b) => (a.time || '99').localeCompare(b.time || '99')).map((t) => (
              <TouchableOpacity key={t.id} style={s.card} onPress={() => setModal({ t: 'task', task: t })}>
                <Text style={s.time}>{t.time ? hh(t.time) : '—'}</Text>
                <Text style={s.title}>{t.title}</Text>
                <Text style={s.mut}>✏️</Text>
              </TouchableOpacity>
            ))}
            <Btn label="＋ Ajouter une tâche" onPress={() => setModal({ t: 'task' })} />
          </>
        )}
        {tab === 'month' && (
          <>
            <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
              <TouchableOpacity onPress={() => setOff(off - 1)}><Text style={s.h1}>‹</Text></TouchableOpacity>
              <Text style={s.h1}>{MOIS[base.getMonth()]} {base.getFullYear()}</Text>
              <TouchableOpacity onPress={() => setOff(off + 1)}><Text style={s.h1}>›</Text></TouchableOpacity>
            </View>
            <View style={s.row}>{ORDER.map((d) => <Text key={d} style={s.dh}>{JOURS[d]}</Text>)}</View>
            <View style={s.row}>
              {cells.map((d, i) => {
                if (!d) return <View key={i} style={s.cell} />;
                const k = ds(d), isSel = k === ds(sel), isT = k === ds(today), has = exc.some((e) => e.date === k), hasEv = events.some((e) => e.date === k);
                return (
                  <TouchableOpacity key={i} style={[s.cell, isSel && { backgroundColor: '#ef6b5b' }, isT && !isSel && { borderWidth: 1, borderColor: '#ef6b5b' }]} onPress={() => setSel(d)}>
                    <Text style={{ color: '#f2efe8', fontWeight: '600' }}>{d.getDate()}</Text>
                    {(has || hasEv) && <Text style={{ color: isSel ? '#fff' : hasEv ? '#5aa9ff' : '#ef6b5b', fontSize: 8 }}>●</Text>}
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={[s.h2, { marginTop: 16 }]}>{JOURS_L[sel.getDay()]} {sel.getDate()} {MOIS[sel.getMonth()]}</Text>
            <DayList date={sel} tasks={tasks} exc={exc} events={events} done={done} toggle={toggle} checkable={ds(sel) === ds(today)} onExc={() => setModal({ t: 'exc', date: sel })} onEv={() => setModal({ t: 'ev', defDate: sel })} onEditEv={(ev) => setModal({ t: 'ev', ev })} />
          </>
        )}
        {tab === 'ev' && (
          <>
            <Text style={s.h1}>Événements</Text>
            {upcoming.length === 0 && <Text style={[s.mut, { marginBottom: 8 }]}>Aucun événement à venir.</Text>}
            {upcoming.map((e) => (
              <TouchableOpacity key={e.id} style={[s.card, s.cardEv]} onPress={() => setModal({ t: 'ev', ev: e })}>
                <Text style={{ fontSize: 20 }}>{ic(e.type)}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={s.title}>{e.title}</Text>
                  <Text style={s.mut}>{fmtDate(e.date)}{e.time ? ' · ' + hh(e.time) : ''}{e.place ? ' · ' + e.place : ''}</Text>
                </View>
              </TouchableOpacity>
            ))}
            <Btn label="＋ Nouvel événement" onPress={() => setModal({ t: 'ev', defDate: today })} />
          </>
        )}
        {tab === 'set' && (
          <>
            <Text style={s.h1}>Réglages</Text>
            <Text style={s.mut}>Heure du récap du matin (notification)</Text>
            <TextInput style={s.in} value={recapIn} onChangeText={setRecapIn} keyboardType="numbers-and-punctuation" />
            <Btn label="Enregistrer l’heure" disabled={!validT(recapIn)} onPress={() => setRecap(normT(recapIn))} />
            <Btn ghost label="Tester la notification (5 s)" onPress={async () => {
              try {
                await Notifications.requestPermissionsAsync();
                const items = dayItems(new Date(), tasks, exc, events);
                await Notifications.scheduleNotificationAsync({ content: { title: 'Test récap', body: items.map((x) => hh(x.time) + ' ' + x.title).join('\n') || 'Rien de prévu' }, trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 5, channelId: 'recap' } });
              } catch (e) {}
            }} />
            <Text style={[s.mut, { marginTop: 12 }]}>
              {notifState === 'denied'
                ? '⚠️ Notifications refusées : le récap ne peut pas arriver.'
                : notifState === 'error'
                ? '⚠️ Impossible de programmer les notifications.'
                : 'Récap programmé pour les 30 prochains jours, reprogrammé à chaque ouverture de l’app.'}
            </Text>
            <Text style={[s.mut, { marginTop: 6 }]}>Sur Android, désactive l’optimisation de batterie pour cette app, sinon le récap de 5h peut être retardé.</Text>
            <Btn ghost label="Ouvrir les réglages de l’app" onPress={() => Linking.openSettings()} />

            <Text style={[s.h2, { marginTop: 22 }]}>Sauvegarde</Text>
            <Text style={s.mut}>Exporte tes données (partage-les vers toi-même, Drive, mail…), puis colle-les ici pour restaurer.</Text>
            <Btn label="Exporter ma sauvegarde" onPress={exportBackup} />
            <TextInput style={[s.in, { minHeight: 80 }]} multiline placeholder="Colle ici le texte de la sauvegarde" placeholderTextColor="#888" value={backupText} onChangeText={setBackupText} />
            <Btn ghost label="Restaurer cette sauvegarde" disabled={!backupText.trim()} onPress={importBackup} />
            {backupMsg ? <Text style={[s.mut, { marginTop: 8 }]}>{backupMsg}</Text> : null}
          </>
        )}
      </ScrollView>
      <View style={s.tabs}>
        {[['today', 'calendar-outline', 'Aujourd’hui'], ['week', 'repeat-outline', 'Semaine'], ['month', 'grid-outline', 'Mois'], ['ev', 'bookmark-outline', 'Événements'], ['set', 'settings-outline', 'Réglages']].map(([k, icn, l]) => (
          <TouchableOpacity key={k} style={s.tab} onPress={() => setTab(k)}>
            <Ionicons name={icn} size={22} color={tab === k ? '#ef6b5b' : '#a29f96'} />
            <Text style={[s.tabT, tab === k && { color: '#ef6b5b' }]}>{l}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {modal && modal.t === 'task' && <TaskModal task={modal.task} onSave={saveTask} onDelete={delTask} onClose={() => setModal(null)} />}
      {modal && modal.t === 'ev' && <EventModal ev={modal.ev} defDate={modal.defDate || today} onSave={saveEvent} onDelete={delEvent} onClose={() => setModal(null)} onAddType={addType} onDelType={delType} />}
      {modal && modal.t === 'exc' && <ExcModal date={modal.date} tasks={tasks} exc={exc} setExc={setExc} onClose={() => setModal(null)} />}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#161514', paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 4 : 54 },
  h1: { color: '#f2efe8', fontSize: 22, fontWeight: '800', marginBottom: 12 },
  h2: { color: '#f2efe8', fontSize: 18, fontWeight: '700', marginBottom: 10 },
  mut: { color: '#a29f96' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#222120', borderRadius: 14, padding: 14, marginBottom: 8 },
  box: { color: '#4cc38a', fontSize: 24 },
  time: { color: '#f2efe8', fontWeight: '800', minWidth: 52 },
  title: { color: '#f2efe8', flex: 1, fontSize: 15 },
  badge: { color: '#ef6b5b', fontSize: 11, fontWeight: '700' },
  cardEv: { borderLeftWidth: 4, borderLeftColor: '#5aa9ff' },
  chip: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 18, backgroundColor: '#2d2b29' },
  chipOn: { backgroundColor: '#ef6b5b' },
  chipT: { color: '#cfccc4', fontWeight: '600' },
  btn: { backgroundColor: '#ef6b5b', padding: 14, borderRadius: 12, alignItems: 'center', marginTop: 8 },
  btnGhost: { backgroundColor: '#2d2b29' },
  btnT: { color: '#fff', fontWeight: '700' },
  in: { backgroundColor: '#2d2b29', color: '#f2efe8', borderRadius: 12, padding: 12, marginBottom: 10 },
  ov: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,.6)' },
  sheet: { backgroundColor: '#222120', padding: 18, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '85%' },
  dh: { width: '13.4%', textAlign: 'center', color: '#a29f96', fontSize: 12 },
  cell: { width: '13.4%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  tabs: { flexDirection: 'row', backgroundColor: '#222120', paddingBottom: Platform.OS === 'ios' ? 22 : 28, paddingTop: 8 },
  tab: { flex: 1, alignItems: 'center' },
  tabT: { color: '#a29f96', fontSize: 10, marginTop: 2 },
});
