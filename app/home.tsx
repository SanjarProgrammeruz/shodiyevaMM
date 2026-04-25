import { Feather, Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  where
} from 'firebase/firestore';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Dimensions,
  KeyboardAvoidingView,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import YoutubePlayer from 'react-native-youtube-iframe';
import { auth, db } from './firebaseConfig';

const { width } = Dimensions.get('window');
const PASS = 80;

// ─── Ranglar palitralari ────────────────────────────────────────────────────

const LIGHT = {
  bg: '#F2F4F8', surf: '#FFFFFF', card: '#FFFFFF', border: '#E4E9F0',
  border2: '#CBD5E1', txt: '#0F172A', sub: '#64748B', mut: '#94A3B8',
  acc: '#4F6BFF', accBg: '#EEF1FF', accTxt: '#3730A3',
  grn: '#16A34A', grnBg: '#DCFCE7', grnTxt: '#14532D',
  amb: '#D97706', ambBg: '#FEF3C7', ambTxt: '#78350F',
  pur: '#7C3AED', purBg: '#F3E8FF', purTxt: '#4C1D95',
  sky: '#0284C7', skyBg: '#E0F2FE', skyTxt: '#0C4A6E',
  red: '#DC2626', redBg: '#FFF0F0', redTxt: '#7F1D1D',
  nav: '#FFFFFF',
};

const DARK = {
  bg: '#080C14', surf: '#0D1421', card: '#111827', border: '#1E2D40',
  border2: '#2A3A50', txt: '#E8F0FE', sub: '#6B8CAE', mut: '#3A4F6A',
  acc: '#5B73FF', accBg: 'rgba(91,115,255,.13)', accTxt: '#A5B4FF',
  grn: '#00D68F', grnBg: 'rgba(0,214,143,.12)', grnTxt: '#6EE7B7',
  amb: '#FFB938', ambBg: 'rgba(255,185,56,.12)', ambTxt: '#FDE68A',
  pur: '#C084FC', purBg: 'rgba(168,85,247,.12)', purTxt: '#E9D5FF',
  sky: '#38BDF8', skyBg: 'rgba(56,189,248,.12)', skyTxt: '#BAE6FD',
  red: '#FF4B7A', redBg: 'rgba(255,75,122,.12)', redTxt: '#FCA5A5',
  nav: '#0D1421',
};

// Kurs rangiga mos accent ranglarni qaytaradi
function accent(colorKey: string, T: typeof LIGHT) {
  const map: Record<string, { col: string; bg: string; txt: string }> = {
    acc: { col: T.acc, bg: T.accBg, txt: T.accTxt },
    pur: { col: T.pur, bg: T.purBg, txt: T.purTxt },
    sky: { col: T.sky, bg: T.skyBg, txt: T.skyTxt },
    grn: { col: T.grn, bg: T.grnBg, txt: T.grnTxt },
    amb: { col: T.amb, bg: T.ambBg, txt: T.ambTxt },
  };
  return map[colorKey] ?? map.acc;
}

// ─── Typlar ─────────────────────────────────────────────────────────────────

interface QuizQuestion {
  question: string;
  options:  string[];
  correct:  number;
}

interface Lesson {
  id:                string;
  title:             string;
  order:             number;
  videoUrl?:         string;
  videoDuration?:    string;
  practicalUrl?:     string;
  practicalDuration?: string;
  theoryText?:       string;
  theoryFileName?:   string;
  theoryFileUri?:    string;
  quiz?:             QuizQuestion[];
}

interface Course {
  id:          string;
  title:       string;
  description?: string;
  category?:   string;
  icon?:       string;
  color?:      string;
  views?:      number;
  createdAt?:  any;
}

interface Result {
  id?:          string;
  studentId:    string;
  courseId:     string;
  lessonId:     string;
  courseTitle:  string;
  lessonTitle:  string;
  score:        number;
  completedAt:  string;
  attempts?:    number;
}

// ─── Badge komponenti ────────────────────────────────────────────────────────

const Badge = ({
  label, col, bg,
}: { label: string; col: string; bg: string }) => (
  <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, backgroundColor: bg, alignSelf: 'flex-start' }}>
    <Text style={{ fontSize: 10, fontWeight: '700', color: col }}>{label}</Text>
  </View>
);

// ─── QuizModal ───────────────────────────────────────────────────────────────

const QuizModal = ({
  lesson, course, studentId, T, onClose,
}: {
  lesson:    Lesson;
  course:    Course;
  studentId: string;
  T:         typeof LIGHT;
  onClose:   () => void;
}) => {
  const questions = lesson.quiz ?? [];
  const [currentQ, setCurrentQ]   = useState(0);
  const [selected,  setSelected]  = useState<number | null>(null);
  const [answers,   setAnswers]   = useState<(number | null)[]>(
    Array(questions.length).fill(null),
  );
  const [submitted, setSubmitted] = useState(false);
  const [score,     setScore]     = useState(0);
  const [saving,    setSaving]    = useState(false);

  if (questions.length === 0) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: T.bg, padding: 24 }}>
        <Text style={{ color: T.sub, fontSize: 15, textAlign: 'center' }}>
          Bu dars uchun test savollar yo'q.
        </Text>
        <TouchableOpacity
          style={{ marginTop: 20, backgroundColor: T.acc, borderRadius: 14, paddingHorizontal: 24, paddingVertical: 12 }}
          onPress={onClose}
        >
          <Text style={{ color: '#fff', fontWeight: '700' }}>Orqaga</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const handleAnswer = (idx: number) => {
    if (submitted) return;
    setSelected(idx);
    const a = [...answers];
    a[currentQ] = idx;
    setAnswers(a);
  };

  const handleNext = () => {
    if (currentQ < questions.length - 1) {
      setCurrentQ(c => c + 1);
      setSelected(answers[currentQ + 1]);
    } else {
      // Hisoblash
      const correct = answers.filter((a, i) => a === questions[i].correct).length;
      const pct     = Math.round((correct / questions.length) * 100);
      setScore(pct);
      setSubmitted(true);
      savResult(pct);
    }
  };

  const savResult = async (pct: number) => {
    setSaving(true);
    try {
      await addDoc(collection(db, 'results'), {
        studentId:   studentId,
        courseId:    course.id,
        lessonId:    lesson.id,
        courseTitle: course.title,
        lessonTitle: lesson.title,
        score:       pct,
        completedAt: new Date().toISOString(),
        attempts:    1,
      } as Omit<Result, 'id'>);
    } catch (e) {
      console.error('Natija saqlashda xato:', e);
    } finally {
      setSaving(false);
    }
  };

  if (submitted) {
    const passed  = score >= PASS;
    const color   = passed ? T.grn : score >= 50 ? T.amb : T.red;
    const bg      = passed ? T.grnBg : score >= 50 ? T.ambBg : T.redBg;
    const txt     = passed ? T.grnTxt : score >= 50 ? T.ambTxt : T.redTxt;
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: T.bg, padding: 24 }}>
        <View style={{ width: 100, height: 100, borderRadius: 50, backgroundColor: bg, justifyContent: 'center', alignItems: 'center', marginBottom: 20 }}>
          <Text style={{ fontSize: 30, fontWeight: '900', color }}>{score}%</Text>
        </View>
        <Text style={{ fontSize: 20, fontWeight: '900', color: T.txt, marginBottom: 8 }}>
          {passed ? '🎉 Tabriklaymiz!' : score >= 50 ? '😊 Yaxshi!' : '😓 Harakat qiling!'}
        </Text>
        <Text style={{ fontSize: 14, color: T.sub, textAlign: 'center', marginBottom: 24 }}>
          {answers.filter((a, i) => a === questions[i].correct).length}/{questions.length} to'g'ri javob
        </Text>
        <Badge label={passed ? 'O\'tdingiz ✓' : 'O\'tmadingiz'} col={txt} bg={bg} />
        <TouchableOpacity
          style={{ marginTop: 30, backgroundColor: T.acc, borderRadius: 14, paddingHorizontal: 32, paddingVertical: 14 }}
          onPress={onClose}
        >
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>Yopish</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const q = questions[currentQ];
  return (
    <ScrollView style={{ flex: 1, backgroundColor: T.bg }} contentContainerStyle={{ padding: 20 }}>
      {/* Progress */}
      <View style={{ marginBottom: 20 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
          <Text style={{ fontSize: 12, color: T.sub }}>Savol {currentQ + 1}/{questions.length}</Text>
          <Text style={{ fontSize: 12, color: T.sub }}>
            {Math.round(((currentQ) / questions.length) * 100)}%
          </Text>
        </View>
        <View style={{ height: 4, backgroundColor: T.border, borderRadius: 2 }}>
          <View style={{
            height: '100%', borderRadius: 2, backgroundColor: T.acc,
            width: `${((currentQ) / questions.length) * 100}%`,
          }} />
        </View>
      </View>

      {/* Savol */}
      <View style={{ backgroundColor: T.surf, borderRadius: 18, borderWidth: 0.5, borderColor: T.border, padding: 20, marginBottom: 16 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: T.txt, lineHeight: 24 }}>{q.question}</Text>
      </View>

      {/* Variantlar */}
      {q.options.map((opt, idx) => {
        const isSelected = selected === idx;
        return (
          <TouchableOpacity
            key={idx}
            style={{
              flexDirection: 'row', alignItems: 'center',
              backgroundColor: isSelected ? T.accBg : T.surf,
              borderRadius: 14, borderWidth: 1,
              borderColor: isSelected ? T.acc : T.border,
              padding: 14, marginBottom: 10, gap: 12,
            }}
            onPress={() => handleAnswer(idx)}
            activeOpacity={0.8}
          >
            <View style={{
              width: 28, height: 28, borderRadius: 14,
              borderWidth: 2,
              borderColor: isSelected ? T.acc : T.border2,
              backgroundColor: isSelected ? T.acc : 'transparent',
              justifyContent: 'center', alignItems: 'center',
            }}>
              {isSelected && <Feather name="check" size={13} color="#fff" />}
            </View>
            <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: isSelected ? T.accTxt : T.txt }}>
              {String.fromCharCode(65 + idx)}. {opt}
            </Text>
          </TouchableOpacity>
        );
      })}

      <TouchableOpacity
        style={{
          backgroundColor: selected !== null ? T.acc : T.border,
          borderRadius: 14, padding: 15, alignItems: 'center', marginTop: 8,
          opacity: selected === null ? 0.5 : 1,
        }}
        onPress={handleNext}
        disabled={selected === null}
      >
        <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>
          {currentQ < questions.length - 1 ? 'Keyingi →' : 'Yakunlash ✓'}
        </Text>
      </TouchableOpacity>
    </ScrollView>
  );
};

// ─── Asosiy Home komponenti ──────────────────────────────────────────────────

export default function Home() {
  const router  = useRouter();
  const user    = auth.currentUser;

  // ─── State ─────────────────────────────────────────────────────────────────
  const [isDark, setIsDark] = useState(false);
  const T = isDark ? DARK : LIGHT;

  const [activeTab, setActiveTab] = useState<'home' | 'progress' | 'favorites' | 'profile'>('home');

  const [courses,     setCourses]     = useState<Course[]>([]);
  const [userProfile, setUserProfile] = useState<any>(null);
  const [results,     setResults]     = useState<Result[]>([]);
  const [favorites,   setFavorites]   = useState<Set<string>>(new Set());
  const [loading,     setLoading]     = useState(true);

  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [lessons,        setLessons]        = useState<Lesson[]>([]);
  const [lessonsLoading, setLessonsLoading] = useState(false);
  const [selectedLesson, setSelectedLesson] = useState<Lesson | null>(null);
  // viewMode: 'menu' | 'video' | 'practical' | 'quiz' | 'theory'
  const [viewMode, setViewMode] = useState<'menu' | 'video' | 'practical' | 'quiz' | 'theory'>('menu');

  const [passModal,    setPassModal]    = useState(false);
  const [oldPass,      setOldPass]      = useState('');
  const [newPass,      setNewPass]      = useState('');
  const [passLoading,  setPassLoading]  = useState(false);

  // ─── Firebase listeners ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    const u1 = onSnapshot(doc(db, 'users', user.uid), snap => setUserProfile(snap.data()));
    const u2 = onSnapshot(
      query(collection(db, 'courses'), orderBy('createdAt', 'desc')),
      snap => {
        setCourses(snap.docs.map(d => ({ id: d.id, ...d.data() } as Course)));
        setLoading(false);
      },
      () => setLoading(false),
    );
    const u3 = onSnapshot(
      query(collection(db, 'results'), where('studentId', '==', user.uid)),
      snap => setResults(snap.docs.map(d => ({ id: d.id, ...d.data() } as Result))),
    );
    return () => { u1(); u2(); u3(); };
  }, [user]);

  useEffect(() => {
    if (!selectedCourse) { setLessons([]); return; }
    setLessonsLoading(true);
    const u = onSnapshot(
      query(
        collection(db, 'courses', selectedCourse.id, 'lessons'),
        orderBy('order', 'asc'),
      ),
      snap => {
        setLessons(snap.docs.map(d => ({ id: d.id, ...d.data() } as Lesson)));
        setLessonsLoading(false);
      },
      () => setLessonsLoading(false),
    );
    return () => u();
  }, [selectedCourse]);

  // ─── BackHandler ────────────────────────────────────────────────────────────
  useEffect(() => {
    const handleBack = () => {
      if (passModal)          { setPassModal(false); return true; }
      if (selectedLesson) {
        if (viewMode !== 'menu') { setViewMode('menu'); return true; }
        setSelectedLesson(null);
        return true;
      }
      if (selectedCourse)     { setSelectedCourse(null); return true; }
      if (activeTab !== 'home') { setActiveTab('home'); return true; }
      return false;
    };
    const handler = BackHandler.addEventListener('hardwareBackPress', handleBack);
    return () => handler.remove();
  }, [passModal, selectedLesson, viewMode, selectedCourse, activeTab]);

  // ─── Hisoblar ───────────────────────────────────────────────────────────────

  // Kurs uchun o'tilgan darslar sonini qaytaradi
  const getPassedCount = useCallback(
    (cId: string) => results.filter(r => r.courseId === cId && r.score >= PASS).length,
    [results],
  );

  // Kurs uchun eng yuqori ball
  const getBestScore = useCallback(
    (cId: string, lId: string) => {
      const filtered = results.filter(r => r.courseId === cId && r.lessonId === lId);
      return filtered.length ? Math.max(...filtered.map(r => r.score)) : null;
    },
    [results],
  );

  const favCourses = useMemo(() => courses.filter(c => favorites.has(c.id)), [courses, favorites]);
  const toggleFav  = (id: string) => setFavorites(prev => {
    const n = new Set(prev);
    n.has(id) ? n.delete(id) : n.add(id);
    return n;
  });

  const overallPct = results.length
    ? Math.round((results.filter(r => r.score >= PASS).length / results.length) * 100)
    : 0;
  const bestScore  = results.length > 0 ? Math.max(...results.map(r => r.score)) : 0;
  const passedCount = results.filter(r => r.score >= PASS).length;

  // ─── Parol yangilash ─────────────────────────────────────────────────────────
  const handlePassUpdate = async () => {
    if (newPass.length < 6) {
      Alert.alert('Xato', "Parol kamida 6 belgi bo'lishi kerak.");
      return;
    }
    setPassLoading(true);
    try {
      const cred = EmailAuthProvider.credential(user!.email!, oldPass);
      await reauthenticateWithCredential(user!, cred);
      await updatePassword(user!, newPass);
      Alert.alert('Ajoyib!', 'Parol yangilandi');
      setPassModal(false);
      setOldPass('');
      setNewPass('');
    } catch {
      Alert.alert('Xato', 'Eski parol noto\'g\'ri yoki xato yuz berdi.');
    } finally {
      setPassLoading(false);
    }
  };

  // ─── Chiqish ─────────────────────────────────────────────────────────────────
  const handleLogout = () => {
    Alert.alert('Chiqish', 'Tizimdan chiqishni istaysizmi?', [
      { text: 'Bekor' },
      {
        text: 'Chiqish', style: 'destructive',
        onPress: () => auth.signOut().then(() => router.replace('/login')),
      },
    ]);
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // RENDER QISMLARI
  // ═══════════════════════════════════════════════════════════════════════════

  // ── Hero widget ─────────────────────────────────────────────────────────────
  const renderHero = () => {
    const offset = 138.2 - (overallPct / 100) * 138.2;
    const barHeights = [40, 60, 25, 90, 65, 38, 75];
    return (
      <View style={[s.hero, { backgroundColor: T.surf, borderColor: T.border }]}>
        <View style={s.heroRow}>
          {/* Doira progress */}
          <View style={s.ring}>
            <Svg width={56} height={56} style={{ transform: [{ rotate: '-90deg' }] }}>
              <Circle cx="28" cy="28" r="22" stroke={T.border} strokeWidth="5" fill="none" />
              <Circle
                cx="28" cy="28" r="22" stroke={T.acc} strokeWidth="5" fill="none"
                strokeDasharray="138.2" strokeDashoffset={offset} strokeLinecap="round"
              />
            </Svg>
            <View style={s.ringC}>
              <Text style={[s.rp, { color: T.acc }]}>{overallPct}%</Text>
              <Text style={[s.rl, { color: T.sub }]}>ball</Text>
            </View>
          </View>

          <View style={{ flex: 1 }}>
            <Text style={[s.ht, { color: T.txt }]}>Yaxshi ketmoqda</Text>
            <Text style={[s.hs, { color: T.sub }]}>
              {passedCount}/{results.length} dars yakunlandi
            </Text>
            <View style={s.bars}>
              {barHeights.map((h, i) => (
                <View
                  key={i}
                  style={[s.bar, {
                    height: `${h}%`,
                    backgroundColor: h > 50 ? T.acc : T.border,
                  }]}
                />
              ))}
            </View>
          </View>
        </View>

        {/* Stats */}
        <View style={[s.hstats, { borderTopColor: T.border }]}>
          <View style={s.hst}>
            <Text style={[s.hsv, { color: T.grn }]}>{passedCount}</Text>
            <Text style={s.hsl}>Yakunlandi</Text>
          </View>
          <View style={[s.hsp, { backgroundColor: T.border }]} />
          <View style={s.hst}>
            <Text style={[s.hsv, { color: T.acc }]}>{bestScore}%</Text>
            <Text style={s.hsl}>Eng yuqori</Text>
          </View>
          <View style={[s.hsp, { backgroundColor: T.border }]} />
          <View style={s.hst}>
            <Text style={[s.hsv, { color: T.sky }]}>{results.length}</Text>
            <Text style={s.hsl}>Urinish</Text>
          </View>
        </View>
      </View>
    );
  };

  // ── Top kurslar (gorizontal scroll) ─────────────────────────────────────────
  const renderTopScroll = () => {
    const sorted = [...courses].sort((a, b) => (b.views ?? 0) - (a.views ?? 0));
    const rankColors = [
      { bg: T.ambBg, txt: T.ambTxt },
      { bg: isDark ? T.mut : '#F0F0F0', txt: isDark ? T.surf : '#555' },
      { bg: T.accBg, txt: T.accTxt },
    ];
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginBottom: 12 }}
        contentContainerStyle={{ gap: 8, paddingRight: 4 }}
      >
        {sorted.slice(0, 5).map((c, i) => {
          const ac = accent(c.color ?? 'acc', T);
          const rc = rankColors[i] ?? { bg: T.border, txt: T.sub };
          const maxViews = sorted[0]?.views ?? 1;
          const fillPct = Math.round(((c.views ?? 0) / maxViews) * 100);
          return (
            <TouchableOpacity
              key={c.id}
              style={[s.topCard, { backgroundColor: T.surf, borderColor: T.border }]}
              onPress={() => setSelectedCourse(c)}
              activeOpacity={0.85}
            >
              {/* Rank badge */}
              <View style={[s.rankBadge, { backgroundColor: rc.bg }]}>
                <Text style={{ fontSize: 10, fontWeight: '700', color: rc.txt }}>{i + 1}</Text>
              </View>
              <View style={[s.topIcon, { backgroundColor: ac.bg }]}>
                <Text style={{ fontSize: 18 }}>{c.icon ?? '📚'}</Text>
              </View>
              <Text style={[s.topName, { color: T.txt }]} numberOfLines={2}>{c.title}</Text>
              <Text style={[s.topViews, { color: T.sub }]}>
                {(c.views ?? 0).toLocaleString()} ko'rish
              </Text>
              <View style={[s.topBar, { backgroundColor: T.border }]}>
                <View style={[s.topFill, { width: `${fillPct}%`, backgroundColor: ac.col }]} />
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    );
  };

  // ── Kurs card ─────────────────────────────────────────────────────────────────
  const renderCourseCard = (c: Course, index: number) => {
    const ac       = accent(c.color ?? 'acc', T);
    const doneCount = getPassedCount(c.id);
    const loved    = favorites.has(c.id);
    const totalLessons = 10; // Firebase'da saqlamasangiz default
    const pct = Math.min(Math.round((doneCount / Math.max(totalLessons, 1)) * 100), 100);
    return (
      <Animated.View key={c.id} entering={FadeInDown.delay(index * 50)}>
        <TouchableOpacity
          style={[s.cc, { backgroundColor: T.surf, borderColor: T.border }]}
          onPress={() => setSelectedCourse(c)}
          activeOpacity={0.85}
        >
          <View style={[s.ccIc, { backgroundColor: ac.bg }]}>
            <Text style={{ fontSize: 18 }}>{c.icon ?? '📚'}</Text>
          </View>
          <View style={s.ccInfo}>
            <Text style={[s.ccN, { color: T.txt }]}>{c.title}</Text>
            <View style={s.ccMeta}>
              <Badge label={c.category ?? 'Asosiy'} col={ac.txt} bg={ac.bg} />
              {doneCount > 0 && (
                <Badge label={`${doneCount} yakunlandi`} col={T.grnTxt} bg={T.grnBg} />
              )}
            </View>
            <View style={[s.pbar, { backgroundColor: T.border }]}>
              <View style={[s.pfill, { width: `${pct}%`, backgroundColor: ac.col }]} />
            </View>
          </View>
          <View style={s.ccRight}>
            <TouchableOpacity
              style={s.heartBtn}
              onPress={() => toggleFav(c.id)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons
                name={loved ? 'heart' : 'heart-outline'}
                size={18}
                color={loved ? T.red : T.mut}
              />
            </TouchableOpacity>
            <Text style={[s.ccPct, { color: ac.col }]}>{pct}%</Text>
          </View>
        </TouchableOpacity>
      </Animated.View>
    );
  };

  // ── Home tab ─────────────────────────────────────────────────────────────────
  const renderHome = () => (
    <View>
      {renderHero()}
      <View style={s.secHd}>
        <Text style={[s.secT, { color: T.txt }]}>Top kurslar</Text>
        <Text style={[s.secA, { color: T.acc }]}>Barchasi</Text>
      </View>
      {renderTopScroll()}

      <View style={s.secHd}>
        <Text style={[s.secT, { color: T.txt }]}>Barcha kurslar</Text>
      </View>
      {courses.length === 0 ? (
        <View style={{ alignItems: 'center', padding: 40 }}>
          <Text style={{ color: T.sub, fontSize: 14 }}>Kurslar yuklanmoqda...</Text>
        </View>
      ) : (
        courses.map((c, i) => renderCourseCard(c, i))
      )}
    </View>
  );

  // ── Progress tab ──────────────────────────────────────────────────────────────
  const renderProgress = () => {
    const activeCourses = new Set(results.map(r => r.courseId)).size;
    return (
      <View>
        {/* Stat grid */}
        <View style={s.statGrid}>
          {[
            { val: passedCount,     lbl: 'Yakunlangan darslar',  color: T.grn  },
            { val: `${bestScore}%`, lbl: 'Eng yuqori ball',       color: T.acc  },
            { val: activeCourses,   lbl: 'Faol kurslar',          color: T.pur  },
            { val: results.length,  lbl: 'Jami urinishlar',       color: T.amb  },
          ].map((item, i) => (
            <Animated.View key={item.lbl} entering={ZoomIn.delay(i * 60)}>
              <View style={[s.statCard, { backgroundColor: T.surf, borderColor: T.border }]}>
                <Text style={[s.statVal, { color: item.color }]}>{item.val}</Text>
                <Text style={[s.statLbl, { color: T.sub }]}>{item.lbl}</Text>
              </View>
            </Animated.View>
          ))}
        </View>

        <View style={s.secHd}>
          <Text style={[s.secT, { color: T.txt }]}>So'nggi natijalar</Text>
        </View>

        {results.length === 0 ? (
          <View style={{ alignItems: 'center', padding: 40 }}>
            <Feather name="activity" size={40} color={T.mut} />
            <Text style={{ color: T.sub, fontSize: 14, marginTop: 12 }}>
              Hali testlar topshirilmagan
            </Text>
          </View>
        ) : (
          results.slice(0, 20).map((r, i) => {
            const rc = r.score >= PASS ? T.grn : r.score >= 50 ? T.amb : T.red;
            const rb = r.score >= PASS ? T.grnBg : r.score >= 50 ? T.ambBg : T.redBg;
            const rt = r.score >= PASS ? T.grnTxt : r.score >= 50 ? T.ambTxt : T.redTxt;
            return (
              <Animated.View key={r.id ?? i} entering={FadeInDown.delay(i * 40)}>
                <View style={[s.resultItem, { backgroundColor: T.surf, borderColor: T.border }]}>
                  <View style={[s.riScore, { backgroundColor: rb }]}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: rt }}>{r.score}%</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: T.txt, marginBottom: 2 }} numberOfLines={1}>
                      {r.lessonTitle}
                    </Text>
                    <Text style={{ fontSize: 10, color: T.sub }}>
                      {r.courseTitle} •{' '}
                      {r.completedAt
                        ? new Date(r.completedAt).toLocaleDateString('uz-UZ')
                        : ''}
                    </Text>
                    <View style={[s.pbar, { backgroundColor: T.border, marginTop: 7 }]}>
                      <View style={[s.pfill, { width: `${r.score}%`, backgroundColor: rc }]} />
                    </View>
                  </View>
                </View>
              </Animated.View>
            );
          })
        )}
      </View>
    );
  };

  // ── Favorites tab ────────────────────────────────────────────────────────────
  const renderFavorites = () => (
    <View>
      <View style={s.secHd}>
        <Text style={[s.secT, { color: T.txt }]}>Sevimli kurslar</Text>
      </View>
      {favCourses.length === 0 ? (
        <View style={{ alignItems: 'center', padding: 40 }}>
          <Ionicons name="heart-outline" size={44} color={T.mut} />
          <Text style={{ color: T.sub, fontSize: 14, marginTop: 12 }}>
            Hozircha sevimli kurslar yo'q
          </Text>
          <Text style={{ color: T.mut, fontSize: 12, marginTop: 4, textAlign: 'center' }}>
            Kurs kartasidagi ♥ belgisiga bosing
          </Text>
        </View>
      ) : (
        favCourses.map((c, i) => renderCourseCard(c, i))
      )}
    </View>
  );

  // ── Profile tab ──────────────────────────────────────────────────────────────
  const renderProfile = () => (
    <View>
      <View style={[s.profileCard, { backgroundColor: T.surf, borderColor: T.border }]}>
        <View style={[s.av, { backgroundColor: T.acc }]}>
          <Text style={{ fontSize: 26, fontWeight: '700', color: '#fff' }}>
            {(userProfile?.displayName ?? user?.email ?? 'T')[0].toUpperCase()}
          </Text>
        </View>
        <Text style={[s.pname, { color: T.txt }]}>
          {userProfile?.displayName ?? 'Talaba'}
        </Text>
        <Text style={[s.pemail, { color: T.sub }]}>{user?.email}</Text>
        <View style={[s.rolePill, { backgroundColor: T.accBg }]}>
          <Text style={{ color: T.accTxt, fontSize: 11, fontWeight: '700' }}>Talaba</Text>
        </View>
      </View>

      <View style={[s.actionGroup, { backgroundColor: T.surf, borderColor: T.border }]}>
        {/* Tungi rejim */}
        <TouchableOpacity style={s.actionRow} onPress={() => setIsDark(!isDark)}>
          <View style={[s.actionIcon, { backgroundColor: T.accBg }]}>
            <Feather name={isDark ? 'sun' : 'moon'} size={15} color={T.acc} />
          </View>
          <Text style={[s.actionLbl, { color: T.txt }]}>Tungi rejim</Text>
          <View style={[s.tog, { backgroundColor: isDark ? T.acc : T.border }]}>
            <View style={[s.tok, { left: isDark ? 21 : 3 }]} />
          </View>
        </TouchableOpacity>

        <View style={[s.actionDiv, { backgroundColor: T.border }]} />

        {/* Parol */}
        <TouchableOpacity style={s.actionRow} onPress={() => setPassModal(true)}>
          <View style={[s.actionIcon, { backgroundColor: T.ambBg }]}>
            <Feather name="lock" size={15} color={T.amb} />
          </View>
          <Text style={[s.actionLbl, { color: T.txt }]}>Parolni yangilash</Text>
          <Feather name="chevron-right" size={16} color={T.sub} />
        </TouchableOpacity>

        <View style={[s.actionDiv, { backgroundColor: T.border }]} />

        {/* Admin bilan bog'lanish */}
        <TouchableOpacity
          style={s.actionRow}
          onPress={() => Linking.openURL('tel:+998901234567')}
        >
          <View style={[s.actionIcon, { backgroundColor: T.grnBg }]}>
            <Feather name="phone-call" size={15} color={T.grn} />
          </View>
          <Text style={[s.actionLbl, { color: T.txt }]}>Admin bilan bog'lanish</Text>
          <Feather name="chevron-right" size={16} color={T.sub} />
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={[s.logoutBtn, { backgroundColor: T.redBg, borderColor: T.red }]}
        onPress={handleLogout}
      >
        <Feather name="log-out" size={16} color={T.redTxt} />
        <Text style={{ fontSize: 13, fontWeight: '700', color: T.redTxt }}>
          Tizimdan chiqish
        </Text>
      </TouchableOpacity>
    </View>
  );

  // ── Kurs detail ekrani ───────────────────────────────────────────────────────
  const renderCourseDetail = () => {
    if (!selectedCourse) return null;
    const ac        = accent(selectedCourse.color ?? 'acc', T);
    const doneCount = getPassedCount(selectedCourse.id);
    const totalLessons = lessons.length || 1;
    const pct = Math.min(Math.round((doneCount / totalLessons) * 100), 100);

    return (
      <View style={{ flex: 1, backgroundColor: T.bg }}>
        {/* Header */}
        <View style={[s.detHeader, { backgroundColor: T.surf, borderBottomColor: T.border }]}>
          <TouchableOpacity
            style={[s.backBtn, { borderColor: T.border, backgroundColor: T.bg }]}
            onPress={() => setSelectedCourse(null)}
          >
            <Feather name="chevron-left" size={16} color={T.sub} />
          </TouchableOpacity>
          <Text style={[s.detTitle, { color: T.txt }]} numberOfLines={1}>
            {selectedCourse.title}
          </Text>
          <TouchableOpacity
            style={s.heartBtn}
            onPress={() => toggleFav(selectedCourse.id)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons
              name={favorites.has(selectedCourse.id) ? 'heart' : 'heart-outline'}
              size={20}
              color={favorites.has(selectedCourse.id) ? T.red : T.sub}
            />
          </TouchableOpacity>
        </View>

        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
          {/* Kurs info card */}
          <View style={[s.courseInfoCard, { backgroundColor: T.surf, borderColor: T.border }]}>
            <View style={s.cicTop}>
              <View style={[s.cicIcon, { backgroundColor: ac.bg }]}>
                <Text style={{ fontSize: 22 }}>{selectedCourse.icon ?? '📚'}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.cicName, { color: T.txt }]}>{selectedCourse.title}</Text>
                <Text style={[s.cicDesc, { color: T.sub }]} numberOfLines={2}>
                  {selectedCourse.description ?? ''}
                </Text>
              </View>
            </View>
            <View style={s.cicStats}>
              <Badge label={selectedCourse.category ?? 'Asosiy'} col={ac.txt} bg={ac.bg} />
              <Badge label={`${doneCount} yakunlandi`} col={T.grnTxt} bg={T.grnBg} />
              <Badge label={`${lessons.length} dars`} col={T.skyTxt} bg={T.skyBg} />
            </View>
            {/* Progress bar */}
            <View style={{ marginTop: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                <Text style={{ fontSize: 11, color: T.sub }}>Umumiy progress</Text>
                <Text style={{ fontSize: 11, fontWeight: '700', color: ac.col }}>{pct}%</Text>
              </View>
              <View style={[s.pbar, { backgroundColor: T.border }]}>
                <View style={[s.pfill, { width: `${pct}%`, backgroundColor: ac.col }]} />
              </View>
            </View>
          </View>

          <View style={s.secHd}>
            <Text style={[s.secT, { color: T.txt }]}>Darslar ({lessons.length})</Text>
          </View>

          {lessonsLoading ? (
            <ActivityIndicator color={T.acc} style={{ marginTop: 40 }} />
          ) : lessons.length === 0 ? (
            <View style={{ alignItems: 'center', padding: 40 }}>
              <Text style={{ color: T.sub }}>Hali darslar yo'q</Text>
            </View>
          ) : (
            lessons.map((l, i) => {
              const bs = getBestScore(selectedCourse.id, l.id);
              const isDone = bs !== null && bs >= PASS;
              const isActive = !isDone && i === lessons.findIndex(x => {
                const bsx = getBestScore(selectedCourse.id, x.id);
                return bsx === null || bsx < PASS;
              });
              return (
                <Animated.View key={l.id} entering={FadeInDown.delay(i * 50)}>
                  <TouchableOpacity
                    style={[
                      s.lessonItem,
                      {
                        backgroundColor: isDone ? T.grnBg : T.surf,
                        borderColor: isDone ? T.grn : isActive ? T.acc : T.border,
                      },
                    ]}
                    onPress={() => {
                      setSelectedLesson(l);
                      setViewMode('menu');
                    }}
                    activeOpacity={0.85}
                  >
                    {/* Raqam yoki done check */}
                    {isDone ? (
                      <View style={[s.lcheck, { backgroundColor: T.grn }]}>
                        <Feather name="check" size={11} color="#fff" />
                      </View>
                    ) : (
                      <View style={[s.lnum, { backgroundColor: isActive ? ac.col : T.mut }]}>
                        <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>
                          {l.order}
                        </Text>
                      </View>
                    )}

                    <View style={s.linfo}>
                      <Text style={[s.ltit, { color: T.txt }]} numberOfLines={1}>
                        {l.title}
                      </Text>
                      <View style={s.lmeta}>
                        {l.videoDuration && (
                          <Badge label={l.videoDuration} col={T.skyTxt} bg={T.skyBg} />
                        )}
                        {(l.quiz?.length ?? 0) > 0 && (
                          <Badge label={`${l.quiz!.length} savol`} col={T.purTxt} bg={T.purBg} />
                        )}
                        {bs !== null && (
                          <Badge label={`${bs}%`} col={T.grnTxt} bg={T.grnBg} />
                        )}
                      </View>
                    </View>
                    <Feather name="chevron-right" size={14} color={T.sub} />
                  </TouchableOpacity>
                </Animated.View>
              );
            })
          )}
        </ScrollView>
      </View>
    );
  };

  // ── Dars modal (menu, video, practical, quiz, theory) ────────────────────────
  const renderLessonModal = () => {
    if (!selectedLesson || !selectedCourse) return null;

    if (viewMode === 'menu') {
      const bs      = getBestScore(selectedCourse.id, selectedLesson.id);
      const ac      = accent(selectedCourse.color ?? 'acc', T);
      const related = lessons.filter(x => x.id !== selectedLesson.id).slice(0, 3);

      return (
        <ScrollView
          style={{ flex: 1, backgroundColor: T.bg }}
          contentContainerStyle={{ padding: 14 }}
        >
          {/* Video placeholder */}
          <TouchableOpacity
            style={s.vmPlayer}
            onPress={() => selectedLesson.videoUrl ? setViewMode('video') : null}
            activeOpacity={0.85}
          >
            <View style={s.playCircle}>
              <Feather name="play" size={20} color="#fff" style={{ marginLeft: 3 }} />
            </View>
          </TouchableOpacity>

          {/* Meta */}
          <View style={[s.vmMeta, { backgroundColor: T.surf, borderColor: T.border }]}>
            <Text style={[s.vmTitle, { color: T.txt }]}>{selectedLesson.title}</Text>
            <View style={s.vmTags}>
              {selectedLesson.videoDuration && (
                <Badge label={selectedLesson.videoDuration} col={T.skyTxt} bg={T.skyBg} />
              )}
              {(selectedLesson.quiz?.length ?? 0) > 0 && (
                <Badge label={`${selectedLesson.quiz!.length} savol`} col={T.purTxt} bg={T.purBg} />
              )}
              {bs !== null && (
                <Badge label={`Natija: ${bs}%`} col={T.grnTxt} bg={T.grnBg} />
              )}
            </View>
            <Text style={[s.vmDesc, { color: T.sub }]}>
              {selectedCourse.title} kursining {selectedLesson.order}-darsi.{' '}
              {selectedLesson.theoryText ? selectedLesson.theoryText.slice(0, 100) + '...' : 'Video ko\'rib, so\'ng testni topshiring.'}
            </Text>
          </View>

          {/* Actions */}
          <View style={s.vmActions}>
            {selectedLesson.videoUrl ? (
              <TouchableOpacity
                style={[s.vmBtn, { backgroundColor: T.acc, borderColor: T.acc }]}
                onPress={() => setViewMode('video')}
              >
                <Feather name="play" size={15} color="#fff" />
                <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>Ko'rish</Text>
              </TouchableOpacity>
            ) : null}

            {selectedLesson.practicalUrl ? (
              <TouchableOpacity
                style={[s.vmBtn, { backgroundColor: T.surf, borderColor: T.border }]}
                onPress={() => setViewMode('practical')}
              >
                <Feather name="play-circle" size={15} color={T.sub} />
                <Text style={{ color: T.txt, fontSize: 12, fontWeight: '700' }}>Amaliy</Text>
              </TouchableOpacity>
            ) : null}

            {(selectedLesson.quiz?.length ?? 0) > 0 ? (
              <TouchableOpacity
                style={[s.vmBtn, { backgroundColor: T.surf, borderColor: T.border }]}
                onPress={() => setViewMode('quiz')}
              >
                <Feather name="edit-3" size={15} color={T.sub} />
                <Text style={{ color: T.txt, fontSize: 12, fontWeight: '700' }}>Test</Text>
              </TouchableOpacity>
            ) : null}

            {selectedLesson.theoryText || selectedLesson.theoryFileName ? (
              <TouchableOpacity
                style={[s.vmBtn, { backgroundColor: T.surf, borderColor: T.border }]}
                onPress={() => setViewMode('theory')}
              >
                <Feather name="book-open" size={15} color={T.sub} />
                <Text style={{ color: T.txt, fontSize: 12, fontWeight: '700' }}>Nazariya</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Keyingi darslar */}
          {related.length > 0 && (
            <>
              <Text style={[s.vmRelatedTitle, { color: T.txt }]}>Keyingi darslar</Text>
              {related.map(r => {
                const rbs = getBestScore(selectedCourse.id, r.id);
                return (
                  <TouchableOpacity
                    key={r.id}
                    style={[s.relatedItem, { backgroundColor: T.surf, borderColor: T.border }]}
                    onPress={() => { setSelectedLesson(r); setViewMode('menu'); }}
                    activeOpacity={0.85}
                  >
                    <View style={[s.riThumb, { backgroundColor: T.border }]}>
                      <Text style={{ fontSize: 16 }}>{selectedCourse.icon ?? '📚'}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[s.riName, { color: T.txt }]} numberOfLines={1}>{r.title}</Text>
                      <Text style={[s.riMeta, { color: T.sub }]}>
                        {r.videoDuration ?? ''}{r.quiz?.length ? ` • ${r.quiz.length} savol` : ''}
                        {rbs !== null ? ` • ${rbs}%` : ''}
                      </Text>
                    </View>
                    <Feather name="chevron-right" size={13} color={T.sub} />
                  </TouchableOpacity>
                );
              })}
            </>
          )}
        </ScrollView>
      );
    }

    if (viewMode === 'video') {
      const ytId = selectedLesson.videoUrl?.includes('v=')
        ? selectedLesson.videoUrl.split('v=')[1].split('&')[0]
        : '';
      return (
        <View style={{ flex: 1, backgroundColor: T.bg, padding: 14 }}>
          {ytId ? (
            <YoutubePlayer height={220} videoId={ytId} />
          ) : (
            <View style={[s.vmPlayer, { marginBottom: 0 }]}>
              <Text style={{ color: '#fff', fontSize: 14 }}>Video havolasi noto'g'ri</Text>
            </View>
          )}
          <View style={{ marginTop: 14 }}>
            <Text style={{ fontSize: 15, fontWeight: '700', color: T.txt, marginBottom: 8 }}>
              {selectedLesson.title}
            </Text>
            {selectedLesson.videoDuration && (
              <Badge label={`⏱ ${selectedLesson.videoDuration}`} col={T.skyTxt} bg={T.skyBg} />
            )}
          </View>
          <TouchableOpacity
            style={[s.vmBtn, { backgroundColor: T.surf, borderColor: T.border, marginTop: 20, flex: 0 }]}
            onPress={() => setViewMode('menu')}
          >
            <Feather name="arrow-left" size={15} color={T.sub} />
            <Text style={{ color: T.txt, fontWeight: '700' }}>Orqaga</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (viewMode === 'practical') {
      const ytId = selectedLesson.practicalUrl?.includes('v=')
        ? selectedLesson.practicalUrl.split('v=')[1].split('&')[0]
        : '';
      return (
        <View style={{ flex: 1, backgroundColor: T.bg, padding: 14 }}>
          {ytId ? (
            <YoutubePlayer height={220} videoId={ytId} />
          ) : (
            <View style={[s.vmPlayer, { marginBottom: 0 }]}>
              <Text style={{ color: '#fff', fontSize: 14 }}>Amaliy video noto'g'ri</Text>
            </View>
          )}
          <View style={{ marginTop: 14 }}>
            <Text style={{ fontSize: 15, fontWeight: '700', color: T.txt, marginBottom: 8 }}>
              Amaliy mashg'ulot
            </Text>
            {selectedLesson.practicalDuration && (
              <Badge label={`⏱ ${selectedLesson.practicalDuration}`} col={T.grnTxt} bg={T.grnBg} />
            )}
          </View>
          <TouchableOpacity
            style={[s.vmBtn, { backgroundColor: T.surf, borderColor: T.border, marginTop: 20, flex: 0 }]}
            onPress={() => setViewMode('menu')}
          >
            <Feather name="arrow-left" size={15} color={T.sub} />
            <Text style={{ color: T.txt, fontWeight: '700' }}>Orqaga</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (viewMode === 'theory') {
      return (
        <ScrollView
          style={{ flex: 1, backgroundColor: T.bg }}
          contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
        >
          <Text style={{ fontSize: 17, fontWeight: '800', color: T.txt, marginBottom: 16 }}>
            Nazariy qism
          </Text>
          {selectedLesson.theoryText ? (
            <View style={[s.vmMeta, { backgroundColor: T.surf, borderColor: T.border }]}>
              <Text style={{ fontSize: 14, color: T.txt, lineHeight: 22 }}>
                {selectedLesson.theoryText}
              </Text>
            </View>
          ) : null}

          {selectedLesson.theoryFileName ? (
            <View style={{
              flexDirection: 'row', alignItems: 'center',
              backgroundColor: T.surf, borderRadius: 14,
              borderWidth: 0.5, borderColor: T.border, padding: 14, marginTop: 12,
            }}>
              <Feather name="file-text" size={20} color={T.pur} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={{ color: T.txt, fontWeight: '700', fontSize: 14 }}>
                  {selectedLesson.theoryFileName}
                </Text>
                <Text style={{ color: T.sub, fontSize: 11, marginTop: 2 }}>Nazariy fayl</Text>
              </View>
              {selectedLesson.theoryFileUri ? (
                <TouchableOpacity
                  onPress={() => Linking.openURL(selectedLesson!.theoryFileUri!)}
                  style={{ backgroundColor: T.purBg, borderRadius: 10, padding: 8 }}
                >
                  <Feather name="download" size={14} color={T.pur} />
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}

          <TouchableOpacity
            style={[s.vmBtn, { backgroundColor: T.surf, borderColor: T.border, marginTop: 20, flex: 0 }]}
            onPress={() => setViewMode('menu')}
          >
            <Feather name="arrow-left" size={15} color={T.sub} />
            <Text style={{ color: T.txt, fontWeight: '700' }}>Orqaga</Text>
          </TouchableOpacity>
        </ScrollView>
      );
    }

    if (viewMode === 'quiz') {
      return (
        <QuizModal
          lesson={selectedLesson}
          course={selectedCourse}
          studentId={user!.uid}
          T={T}
          onClose={() => setViewMode('menu')}
        />
      );
    }

    return null;
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // LOADING
  // ═══════════════════════════════════════════════════════════════════════════
  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: T.bg }}>
        <ActivityIndicator color={T.acc} size="large" />
        <Text style={{ color: T.sub, marginTop: 12, fontSize: 14 }}>Yuklanmoqda...</Text>
      </View>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // ROOT RENDER
  // ═══════════════════════════════════════════════════════════════════════════

  return (
    <SafeAreaView style={[s.fill, { backgroundColor: T.bg }]}>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={T.surf}
      />

      {/* ── Kurs detail (selectedCourse bor, selectedLesson yo'q) ── */}
      {selectedCourse && !selectedLesson && renderCourseDetail()}

      {/* ── Asosiy ekran (selectedCourse yo'q) ── */}
      {!selectedCourse && (
        <>
          {/* Topbar */}
          <View style={[s.topbar, { backgroundColor: T.surf, borderBottomColor: T.border }]}>
            <View>
              <Text style={[s.greet, { color: T.sub }]}>Xush kelibsiz,</Text>
              <Text style={[s.uname, { color: T.txt }]}>
                {userProfile?.displayName ?? 'Talaba'}
              </Text>
            </View>
            <View style={s.topbtns}>
              <TouchableOpacity
                style={[s.tbtn, { borderColor: T.border, backgroundColor: T.bg }]}
                onPress={() => setIsDark(!isDark)}
              >
                <Feather name={isDark ? 'sun' : 'moon'} size={16} color={T.sub} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.tbtn, { borderColor: T.border, backgroundColor: T.bg }]}
              >
                <Feather name="bell" size={16} color={T.sub} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Tab content */}
          <ScrollView
            contentContainerStyle={{ padding: 14, paddingBottom: 100 }}
            showsVerticalScrollIndicator={false}
          >
            {activeTab === 'home'      && renderHome()}
            {activeTab === 'progress'  && renderProgress()}
            {activeTab === 'favorites' && renderFavorites()}
            {activeTab === 'profile'   && renderProfile()}
          </ScrollView>

          {/* Bottom nav */}
          <View style={[s.nav, { backgroundColor: T.nav, borderTopColor: T.border }]}>
            {([
              { id: 'home',      icon: 'home',     label: 'Bosh'     },
              { id: 'progress',  icon: 'activity',  label: 'Natijalar'},
              { id: 'favorites', icon: 'heart',     label: 'Sevimli'  },
              { id: 'profile',   icon: 'user',      label: 'Profil'   },
            ] as const).map(t => {
              const active = activeTab === t.id;
              return (
                <TouchableOpacity
                  key={t.id}
                  style={s.ni}
                  onPress={() => setActiveTab(t.id)}
                  activeOpacity={0.8}
                >
                  <Feather name={t.icon as any} size={20} color={active ? T.acc : T.sub} />
                  <Text style={[s.nlbl, { color: active ? T.acc : T.sub, fontWeight: active ? '700' : '400' }]}>
                    {t.label}
                  </Text>
                  {active && <View style={[s.ndot, { backgroundColor: T.acc }]} />}
                </TouchableOpacity>
              );
            })}
          </View>
        </>
      )}

      {/* ── Dars modal ── */}
      <Modal
        visible={!!selectedLesson}
        animationType="slide"
        onRequestClose={() => {
          if (viewMode !== 'menu') { setViewMode('menu'); }
          else { setSelectedLesson(null); }
        }}
      >
        <SafeAreaView style={[s.fill, { backgroundColor: T.bg }]}>
          <StatusBar
            barStyle={isDark ? 'light-content' : 'dark-content'}
            backgroundColor={T.surf}
          />
          {/* Modal header */}
          <View style={[s.detHeader, { backgroundColor: T.surf, borderBottomColor: T.border }]}>
            <TouchableOpacity
              style={[s.backBtn, { borderColor: T.border, backgroundColor: T.bg }]}
              onPress={() => {
                if (viewMode !== 'menu') { setViewMode('menu'); }
                else { setSelectedLesson(null); }
              }}
            >
              {viewMode !== 'menu'
                ? <Feather name="arrow-left" size={16} color={T.sub} />
                : <Feather name="x" size={16} color={T.sub} />}
            </TouchableOpacity>
            <Text style={[s.detTitle, { color: T.txt }]} numberOfLines={1}>
              {viewMode === 'menu'      ? selectedLesson?.title :
               viewMode === 'video'    ? 'Video darslik' :
               viewMode === 'practical'? 'Amaliy mashg\'ulot' :
               viewMode === 'theory'   ? 'Nazariy qism' :
               'Test'}
            </Text>
          </View>
          {renderLessonModal()}
        </SafeAreaView>
      </Modal>

      {/* ── Parol yangilash modali ── */}
      <Modal visible={passModal} transparent animationType="fade">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 }}
        >
          <View style={{ backgroundColor: T.card, borderRadius: 20, padding: 20 }}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: T.txt, marginBottom: 16 }}>
              Parolni yangilash
            </Text>
            <TextInput
              placeholder="Eski parol"
              placeholderTextColor={T.mut}
              style={{
                borderWidth: 0.5, borderColor: T.border, padding: 12,
                borderRadius: 12, color: T.txt, marginBottom: 12,
                backgroundColor: T.bg,
              }}
              secureTextEntry
              value={oldPass}
              onChangeText={setOldPass}
            />
            <TextInput
              placeholder="Yangi parol (kamida 6 belgi)"
              placeholderTextColor={T.mut}
              style={{
                borderWidth: 0.5, borderColor: T.border, padding: 12,
                borderRadius: 12, color: T.txt, marginBottom: 20,
                backgroundColor: T.bg,
              }}
              secureTextEntry
              value={newPass}
              onChangeText={setNewPass}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                style={{
                  flex: 1, padding: 14, borderRadius: 12,
                  borderWidth: 0.5, borderColor: T.border, backgroundColor: T.bg,
                }}
                onPress={() => { setPassModal(false); setOldPass(''); setNewPass(''); }}
              >
                <Text style={{ color: T.sub, textAlign: 'center', fontWeight: '700' }}>Bekor</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{ flex: 1, padding: 14, borderRadius: 12, backgroundColor: T.acc }}
                onPress={handlePassUpdate}
              >
                {passLoading
                  ? <ActivityIndicator color="#fff" />
                  : <Text style={{ color: '#fff', textAlign: 'center', fontWeight: '700' }}>Saqlash</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// STYLES — HTML dizayniga to'liq mos
// ═══════════════════════════════════════════════════════════════════════════════
const s = StyleSheet.create({
  fill: { flex: 1 },

  topbar:  { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, borderBottomWidth: 0.5 },
  greet:   { fontSize: 11, marginBottom: 1 },
  uname:   { fontSize: 18, fontWeight: '700', lineHeight: 22 },
  topbtns: { flexDirection: 'row', gap: 8 },
  tbtn:    { width: 36, height: 36, borderRadius: 12, borderWidth: 0.5, justifyContent: 'center', alignItems: 'center' },

  hero:    { borderRadius: 20, borderWidth: 0.5, padding: 15, marginBottom: 12 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  ring:    { width: 56, height: 56, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  ringC:   { position: 'absolute', alignItems: 'center' },
  rp:      { fontSize: 13, fontWeight: '700' },
  rl:      { fontSize: 8 },
  ht:      { fontSize: 14, fontWeight: '700', marginBottom: 2 },
  hs:      { fontSize: 11, marginBottom: 7 },
  bars:    { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 16 },
  bar:     { flex: 1, borderRadius: 2 },
  hstats:  { flexDirection: 'row', paddingTop: 10, borderTopWidth: 0.5 },
  hst:     { flex: 1, alignItems: 'center' },
  hsv:     { fontSize: 16, fontWeight: '700' },
  hsl:     { fontSize: 9, marginTop: 1 },
  hsp:     { width: 0.5, marginVertical: 3 },

  secHd: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 9, marginTop: 4 },
  secT:  { fontSize: 13, fontWeight: '700' },
  secA:  { fontSize: 11 },

  topCard:   { width: 150, borderRadius: 16, borderWidth: 0.5, padding: 12, marginRight: 8 },
  rankBadge: { position: 'absolute', top: 10, right: 10, width: 22, height: 22, borderRadius: 11, justifyContent: 'center', alignItems: 'center' },
  topIcon:   { width: 38, height: 38, borderRadius: 11, justifyContent: 'center', alignItems: 'center', marginBottom: 8 },
  topName:   { fontSize: 12, fontWeight: '700', lineHeight: 16, marginBottom: 4 },
  topViews:  { fontSize: 10, marginBottom: 6 },
  topBar:    { height: 3, borderRadius: 2, overflow: 'hidden' },
  topFill:   { height: '100%', borderRadius: 2 },

  cc:      { flexDirection: 'row', alignItems: 'center', borderRadius: 16, borderWidth: 0.5, padding: 12, marginBottom: 8 },
  ccIc:    { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  ccInfo:  { flex: 1, minWidth: 0, marginHorizontal: 10 },
  ccN:     { fontSize: 13, fontWeight: '700', marginBottom: 4 },
  ccMeta:  { flexDirection: 'row', gap: 4, flexWrap: 'wrap' },
  ccRight: { alignItems: 'flex-end', gap: 4 },
  ccPct:   { fontSize: 12, fontWeight: '700' },
  heartBtn:{ padding: 4 },
  pbar:    { height: 4, borderRadius: 2, overflow: 'hidden', marginTop: 7 },
  pfill:   { height: '100%', borderRadius: 2 },

  statGrid:  { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  statCard:  { width: (width - 36) / 2, borderRadius: 16, borderWidth: 0.5, padding: 14, alignItems: 'center' },
  statVal:   { fontSize: 22, fontWeight: '700', marginBottom: 2 },
  statLbl:   { fontSize: 10, textAlign: 'center' },
  resultItem:{ flexDirection: 'row', alignItems: 'center', borderRadius: 14, borderWidth: 0.5, padding: 12, marginBottom: 8, gap: 12 },
  riScore:   { width: 44, height: 44, borderRadius: 14, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },

  profileCard: { borderRadius: 20, borderWidth: 0.5, padding: 20, alignItems: 'center', marginBottom: 12 },
  av:          { width: 64, height: 64, borderRadius: 20, justifyContent: 'center', alignItems: 'center', marginBottom: 10 },
  pname:       { fontSize: 17, fontWeight: '700', marginBottom: 2 },
  pemail:      { fontSize: 11, marginBottom: 10 },
  rolePill:    { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 20 },

  actionGroup: { borderRadius: 18, borderWidth: 0.5, overflow: 'hidden', marginBottom: 10 },
  actionRow:   { flexDirection: 'row', alignItems: 'center', padding: 13, paddingHorizontal: 16, gap: 12 },
  actionIcon:  { width: 32, height: 32, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  actionLbl:   { flex: 1, fontSize: 13, fontWeight: '600' },
  actionDiv:   { height: 0.5, marginLeft: 60 },
  tog:         { width: 40, height: 22, borderRadius: 11, justifyContent: 'center' },
  tok:         { width: 16, height: 16, borderRadius: 8, backgroundColor: '#fff', position: 'absolute' },
  logoutBtn:   { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 13, borderRadius: 16, borderWidth: 0.5, marginBottom: 20 },

  detHeader: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10, borderBottomWidth: 0.5 },
  backBtn:   { width: 34, height: 34, borderRadius: 11, borderWidth: 0.5, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  detTitle:  { flex: 1, fontSize: 15, fontWeight: '700' },

  courseInfoCard: { borderRadius: 18, borderWidth: 0.5, padding: 14, marginBottom: 14 },
  cicTop:         { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  cicIcon:        { width: 48, height: 48, borderRadius: 14, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  cicName:        { fontSize: 16, fontWeight: '700', marginBottom: 3 },
  cicDesc:        { fontSize: 11, lineHeight: 16 },
  cicStats:       { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 4 },

  lessonItem: { flexDirection: 'row', alignItems: 'center', borderRadius: 15, borderWidth: 0.5, padding: 11, paddingHorizontal: 13, marginBottom: 8, gap: 10 },
  lnum:       { width: 30, height: 30, borderRadius: 9, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  lcheck:     { width: 30, height: 30, borderRadius: 15, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  linfo:      { flex: 1, minWidth: 0 },
  ltit:       { fontSize: 12, fontWeight: '700', marginBottom: 4 },
  lmeta:      { flexDirection: 'row', gap: 4, flexWrap: 'wrap' },

  vmPlayer:      { backgroundColor: '#000', borderRadius: 16, marginBottom: 14, aspectRatio: 16/9, justifyContent: 'center', alignItems: 'center' },
  playCircle:    { width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.15)', justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: 'rgba(255,255,255,0.3)' },
  vmMeta:        { borderRadius: 16, borderWidth: 0.5, padding: 14, marginBottom: 12 },
  vmTitle:       { fontSize: 15, fontWeight: '700', marginBottom: 6 },
  vmTags:        { flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 10 },
  vmDesc:        { fontSize: 12, lineHeight: 19 },
  vmActions:     { flexDirection: 'row', gap: 8, marginBottom: 14, flexWrap: 'wrap' },
  vmBtn:         { flex: 1, minWidth: 80, padding: 11, borderRadius: 14, borderWidth: 0.5, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  vmRelatedTitle:{ fontSize: 13, fontWeight: '700', marginBottom: 8 },
  relatedItem:   { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 13, borderWidth: 0.5, padding: 10, marginBottom: 7 },
  riThumb:       { width: 54, height: 36, borderRadius: 8, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  riName:        { fontSize: 12, fontWeight: '600' },
  riMeta:        { fontSize: 10, marginTop: 2 },

  nav:  { flexDirection: 'row', justifyContent: 'space-around', paddingTop: 8, paddingBottom: 20, borderTopWidth: 0.5 },
  ni:   { alignItems: 'center', paddingVertical: 4, paddingHorizontal: 12 },
  nlbl: { fontSize: 10, marginTop: 3 },
  ndot: { width: 4, height: 4, borderRadius: 2, marginTop: 2 },
});