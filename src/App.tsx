import React, { useState, useEffect, useMemo } from 'react';
import { 
  collection, 
  onSnapshot, 
  query, 
  where, 
  orderBy, 
  Timestamp, 
  serverTimestamp,
  getDocs,
  runTransaction,
  doc,
  writeBatch,
  deleteDoc
} from 'firebase/firestore';
import { 
  onAuthStateChanged, 
  signOut, 
  signInAnonymously,
  User 
} from 'firebase/auth';
import { db, auth } from './firebase';
import { 
  LayoutDashboard, 
  PlusCircle, 
  History, 
  LogOut, 
  User as UserIcon, 
  Cpu, 
  Clock, 
  CheckCircle2, 
  AlertCircle,
  Loader2,
  ArrowRight,
  XCircle,
  Trash2
} from 'lucide-react';
import { 
  PieChart,
  Pie,
  Tooltip, 
  ResponsiveContainer, 
  Cell
} from 'recharts';
import { format, addHours, isAfter } from 'date-fns';

// --- Types ---
interface Application {
  id: string;
  userId: string;
  userName: string;
  cards: number;
  durationHours: number;
  startTime: Timestamp;
  endTime: Timestamp;
  status: 'pending' | 'active' | 'completed' | 'rejected';
  createdAt: Timestamp;
}

const MAX_CARDS = 64;
const WHITELIST = [
  'Admin', '王帅', '史可欣', '刘汉文', '卫文杰', '张德昊', 
  '王静雅', '刘骁郦', '张藉元', '孙谦', '单以盟', '周仔谏', 
  '梁雨', '曹鸿霖', '郑炜', '钟著晖', '宋昱柯', '杨禹'
]; // 指定用户列表
const SYSTEM_ACCESS_CODE = 'malulab-226-auth'; // 统一访问码
const ADMIN_ACCESS_CODE = 'zjy1231231231119'; // 管理员专用码

// --- Error Handling ---
enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [userName, setUserName] = useState<string | null>(localStorage.getItem('server_manager_name'));
  const [loading, setLoading] = useState(true);
  const [applications, setApplications] = useState<Application[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Login Form State
  const [tempName, setTempName] = useState('');
  const [tempCode, setTempCode] = useState(''); // 临时存放访问码

  // Application Form State
  const [cards, setCards] = useState(1);
  const [duration, setDuration] = useState(1);
  const [startTimeStr, setStartTimeStr] = useState(format(new Date(), "yyyy-MM-dd'T'HH:mm"));

  // --- Auth ---
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      if (u && userName) {
        // 检查当前已保存的用户是否仍在白名单中
        if (!WHITELIST.includes(userName)) {
          handleLogout();
        } else {
          setUser(u);
        }
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [userName]);

  const handleNameLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = tempName.trim();
    
    // 1. 校验白名单
    if (!WHITELIST.includes(name)) {
      setError("User not authorized. Please contact the administrator.");
      return;
    }

    // 2. 校验访问码
    const expectedCode = (name === 'Admin') ? ADMIN_ACCESS_CODE : SYSTEM_ACCESS_CODE;
    if (tempCode !== expectedCode) {
      setError("Invalid Access Code.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const cred = await signInAnonymously(auth);
      localStorage.setItem('server_manager_name', name);
      setUserName(name);
      setUser(cred.user);
    } catch (err) {
      console.error("Login Error:", err);
      setError("Connection failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    signOut(auth);
    localStorage.removeItem('server_manager_name');
    setUserName(null);
    setUser(null);
  };

  const [showClearConfirm, setShowClearConfirm] = useState(false);

  const handleClearAll = async () => {
    if (!showClearConfirm) {
      setShowClearConfirm(true);
      setTimeout(() => setShowClearConfirm(false), 3000); // Reset after 3 seconds
      return;
    }
    
    setIsSubmitting(true);
    setShowClearConfirm(false);
    try {
      const q = query(collection(db, 'applications'));
      const snapshot = await getDocs(q);
      const batch = writeBatch(db);
      snapshot.docs.forEach((doc) => {
        batch.delete(doc.ref);
      });
      await batch.commit();
      setSuccess("All history cleared successfully.");
    } catch (err: any) {
      setError(err.message || "Failed to clear history. Check your permissions.");
      console.error(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteApplication = async (appId: string) => {
    setIsSubmitting(true);
    try {
      await deleteDoc(doc(db, 'applications', appId));
      setSuccess("Record deleted successfully.");
    } catch (err: any) {
      setError(err.message || "Failed to delete record. Check your permissions.");
      console.error(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  // --- Data Fetching ---
  useEffect(() => {
    if (!user) return;

    const q = query(
      collection(db, 'applications'),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const apps = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Application[];
      
      setApplications(apps);
    }, (err) => {
      handleFirestoreError(err, OperationType.LIST, 'applications');
    });

    return () => unsubscribe();
  }, [user]);

  // --- Derived Data ---
  const activeApplications = useMemo(() => {
    const now = new Date();
    return applications.filter(app => 
      app.status === 'active' && !isAfter(now, app.endTime.toDate())
    );
  }, [applications]);

  const totalCardsInUse = useMemo(() => {
    const sum = activeApplications.reduce((acc, app) => acc + (Number(app.cards) || 0), 0);
    return isNaN(sum) ? 0 : sum;
  }, [activeApplications]);

  const usageData = useMemo(() => [
    { name: 'In Use', value: totalCardsInUse || 0, color: '#ef4444' },
    { name: 'Available', value: Math.max(0, MAX_CARDS - (totalCardsInUse || 0)), color: '#22c55e' }
  ], [totalCardsInUse]);

  // --- Actions ---
  const submitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    
    setIsSubmitting(true);
    setError(null);
    setSuccess(null);

    const newStart = new Date(startTimeStr);
    const newEnd = addHours(newStart, duration);
    const requestedCards = Number(cards);

    try {
      await runTransaction(db, async (transaction) => {
        // 1. 获取所有可能影响该时间段的申请（active 状态且结束时间在申请开始之后）
        const activeQuery = query(
          collection(db, 'applications'),
          where('status', '==', 'active')
        );
        
        let snapshot;
        try {
          snapshot = await getDocs(activeQuery);
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, 'applications');
          return;
        }
        
        const existingApps = snapshot.docs.map(d => d.data() as Application);

        // 2. 找出所有重叠的申请
        const overlappingApps = existingApps.filter(app => {
          const start = app.startTime.toDate();
          const end = app.endTime.toDate();
          return start < newEnd && end > newStart;
        });

        // 3. 检查时间轴上的每一个关键点
        // 关键点包括：新申请的开始/结束，以及所有重叠申请的开始/结束
        const timePoints = new Set<number>();
        timePoints.add(newStart.getTime());
        timePoints.add(newEnd.getTime());
        overlappingApps.forEach(app => {
          const s = app.startTime.toDate().getTime();
          const e = app.endTime.toDate().getTime();
          if (s >= newStart.getTime() && s < newEnd.getTime()) timePoints.add(s);
          if (e > newStart.getTime() && e <= newEnd.getTime()) timePoints.add(e);
        });

        const sortedPoints = Array.from(timePoints).sort((a, b) => a - b);

        // 检查每个区间的总用量
        for (let i = 0; i < sortedPoints.length; i++) {
          const t = sortedPoints[i];
          const usageAtT = overlappingApps.reduce((sum, app) => {
            const s = app.startTime.toDate().getTime();
            const e = app.endTime.toDate().getTime();
            // 如果该任务在 t 时刻正在运行（包含左边界，不包含右边界）
            if (s <= t && e > t) return sum + app.cards;
            return sum;
          }, 0);

          if (usageAtT + requestedCards > MAX_CARDS) {
            const conflictTime = format(new Date(t), 'HH:mm');
            throw new Error(`Conflict at ${conflictTime}. Total usage would be ${usageAtT + requestedCards}/${MAX_CARDS}.`);
          }
        }

        // 4. 创建申请
        const newAppRef = doc(collection(db, 'applications'));
        transaction.set(newAppRef, {
          userId: user.uid,
          userName: userName || 'Anonymous',
          cards: requestedCards,
          durationHours: Number(duration),
          startTime: Timestamp.fromDate(newStart),
          endTime: Timestamp.fromDate(newEnd),
          status: 'active',
          createdAt: serverTimestamp()
        });
      });

      setSuccess("Application approved! Resources reserved.");
      setCards(1);
      setDuration(1);
    } catch (err: any) {
      if (err.message.includes('Conflict') || err.message.includes('Limit')) {
        setError(err.message);
      } else {
        handleFirestoreError(err, OperationType.WRITE, 'applications');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f8fafc]">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  if (!user || !userName) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#f8fafc] p-4">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-8 border border-slate-100">
          <div className="w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center mx-auto mb-6">
            <Cpu className="w-8 h-8 text-blue-600" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mb-2 text-center">GPU Resource Manager</h1>
          <p className="text-slate-500 mb-8 text-center">Enter your authorized name and access code to start managing server resources.</p>
          
          <form onSubmit={handleNameLogin} className="space-y-4">
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">Your Name</label>
              <div className="relative">
                <input 
                  type="text" 
                  value={tempName}
                  onChange={(e) => setTempName(e.target.value)}
                  placeholder="Authorized Name"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
                  required
                />
                <UserIcon className="absolute right-4 top-3.5 w-5 h-5 text-slate-400" />
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">Access Code</label>
              <div className="relative">
                <input 
                  type="password" 
                  value={tempCode}
                  onChange={(e) => setTempCode(e.target.value)}
                  placeholder="Enter system code"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
                  required
                />
                <Clock className="absolute right-4 top-3.5 w-5 h-5 text-slate-400" />
              </div>
            </div>

            {error && (
              <div className="p-4 bg-red-50 border border-red-100 rounded-xl flex items-start gap-3 text-red-700 text-sm">
                <AlertCircle className="w-5 h-5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button 
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-3 bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 px-6 rounded-xl transition-all shadow-lg shadow-blue-200"
            >
              {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : (
                <>
                  Enter System
                  <ArrowRight className="w-5 h-5" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 font-sans">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cpu className="w-6 h-6 text-blue-600" />
            <span className="font-bold text-lg tracking-tight">ServerManager</span>
          </div>
          <div className="flex items-center gap-4">
            <div className="hidden sm:flex flex-col items-end">
              <span className="text-sm font-bold">{userName}</span>
              <span className="text-xs text-slate-400">Active Session</span>
            </div>
            <button 
              onClick={handleLogout}
              className="p-2 hover:bg-slate-100 rounded-full text-slate-500 transition-colors"
              title="Logout"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          
          {/* Left Column: Monitoring */}
          <div className="lg:col-span-2 space-y-8">
            
            {/* Real-time Monitor Card */}
            <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
              <div className="flex items-center justify-between mb-6">
                <div className="flex items-center gap-2">
                  <LayoutDashboard className="w-5 h-5 text-blue-600" />
                  <h2 className="font-bold text-lg">Real-time Usage</h2>
                </div>
                <div className="px-3 py-1 bg-blue-50 text-blue-700 rounded-full text-xs font-bold uppercase tracking-wider">
                  Live
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
                <div className="h-64 relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={usageData}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={80}
                        paddingAngle={5}
                        dataKey="value"
                      >
                        {usageData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-3xl font-bold">{totalCardsInUse}</span>
                    <span className="text-xs text-slate-500 uppercase">Devices In Use</span>
                  </div>
                </div>

                <div className="space-y-6">
                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-100">
                    <div className="text-sm text-slate-500 mb-1">Total Capacity</div>
                    <div className="text-2xl font-bold">{MAX_CARDS} Devices</div>
                    <div className="mt-2 w-full bg-slate-200 rounded-full h-2">
                      <div 
                        className={`h-2 rounded-full transition-all duration-500 ${totalCardsInUse > 50 ? 'bg-red-500' : 'bg-blue-500'}`}
                        style={{ width: `${(totalCardsInUse / MAX_CARDS) * 100}%` }}
                      ></div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="p-4 bg-green-50 rounded-xl border border-green-100">
                      <div className="text-xs text-green-600 font-bold uppercase mb-1">Available</div>
                      <div className="text-xl font-bold text-green-700">{MAX_CARDS - totalCardsInUse}</div>
                    </div>
                    <div className="p-4 bg-blue-50 rounded-xl border border-blue-100">
                      <div className="text-xs text-blue-600 font-bold uppercase mb-1">Active Jobs</div>
                      <div className="text-xl font-bold text-blue-700">{activeApplications.length}</div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* History Table */}
            <section className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
              <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <History className="w-5 h-5 text-blue-600" />
                  <h2 className="font-bold text-lg">Application History</h2>
                </div>
                {userName === 'Admin' && (
                  <button 
                    onClick={handleClearAll}
                    disabled={isSubmitting || applications.length === 0}
                    className={`text-xs font-bold flex items-center gap-1 px-3 py-1.5 rounded-lg transition-all ${
                      showClearConfirm 
                        ? 'bg-red-600 text-white hover:bg-red-700' 
                        : 'bg-red-50 text-red-600 hover:bg-red-100'
                    }`}
                  >
                    <XCircle className="w-4 h-4" />
                    {showClearConfirm ? 'Click again to confirm' : 'Clear All'}
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 text-xs font-bold uppercase tracking-wider">
                      <th className="px-6 py-4">User</th>
                      <th className="px-6 py-4">Devices</th>
                      <th className="px-6 py-4">Duration</th>
                      <th className="px-6 py-4">End Time</th>
                      <th className="px-6 py-4">Status</th>
                      <th className="px-6 py-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {applications.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-6 py-12 text-center text-slate-400 italic">
                          No applications found.
                        </td>
                      </tr>
                    ) : (
                      applications.map((app) => {
                        const isExpired = isAfter(new Date(), app.endTime.toDate());
                        const status = isExpired && app.status === 'active' ? 'completed' : app.status;

                        return (
                          <tr key={app.id} className="hover:bg-slate-50 transition-colors">
                            <td className="px-6 py-4">
                              <div className="font-medium text-sm">{app.userName}</div>
                              <div className="text-xs text-slate-400">{format(app.createdAt.toDate(), 'MMM d, HH:mm')}</div>
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-1 font-mono font-bold text-blue-600">
                                <Cpu className="w-3 h-3" />
                                {app.cards}
                              </div>
                            </td>
                            <td className="px-6 py-4 text-sm text-slate-600">
                              {app.durationHours}h
                            </td>
                            <td className="px-6 py-4 text-sm text-slate-600">
                              {format(app.endTime.toDate(), 'HH:mm')}
                            </td>
                            <td className="px-6 py-4">
                              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                status === 'active' ? 'bg-green-100 text-green-700' :
                                status === 'completed' ? 'bg-slate-100 text-slate-600' :
                                'bg-red-100 text-red-700'
                              }`}>
                                {status === 'active' ? <CheckCircle2 className="w-3 h-3" /> : null}
                                {status.toUpperCase()}
                              </span>
                            </td>
                            <td className="px-6 py-4 text-right">
                              {(app.userId === user?.uid || userName === 'Admin') && (
                                <button
                                  onClick={() => handleDeleteApplication(app.id)}
                                  disabled={isSubmitting}
                                  className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                                  title="Delete Record"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* Right Column: Application Form */}
          <div className="space-y-8">
            <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 sticky top-24">
              <div className="flex items-center gap-2 mb-6">
                <PlusCircle className="w-5 h-5 text-blue-600" />
                <h2 className="font-bold text-lg">New Application</h2>
              </div>

              <form onSubmit={submitApplication} className="space-y-6">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Start Time
                  </label>
                  <div className="relative">
                    <input 
                      type="datetime-local" 
                      value={startTimeStr}
                      onChange={(e) => setStartTimeStr(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    GPU Devices (Max 64)
                  </label>
                  <div className="relative">
                    <input 
                      type="number" 
                      min="1" 
                      max="64"
                      value={isNaN(cards) ? '' : cards}
                      onChange={(e) => {
                        const val = parseInt(e.target.value);
                        setCards(isNaN(val) ? 0 : val);
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
                      required
                    />
                    <Cpu className="absolute right-4 top-3.5 w-5 h-5 text-slate-400" />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Duration (Hours)
                  </label>
                  <div className="relative">
                    <input 
                      type="number" 
                      min="0.5" 
                      step="0.5"
                      value={isNaN(duration) ? '' : duration}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setDuration(isNaN(val) ? 0 : val);
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
                      required
                    />
                    <Clock className="absolute right-4 top-3.5 w-5 h-5 text-slate-400" />
                  </div>
                </div>

                {error && (
                  <div className="p-4 bg-red-50 border border-red-100 rounded-xl flex items-start gap-3 text-red-700 text-sm">
                    <AlertCircle className="w-5 h-5 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {success && (
                  <div className="p-4 bg-green-50 border border-green-100 rounded-xl flex items-start gap-3 text-green-700 text-sm">
                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                    <span>{success}</span>
                  </div>
                )}

                <button 
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold py-4 px-6 rounded-xl transition-all shadow-lg shadow-blue-100 flex items-center justify-center gap-2"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <>
                      <PlusCircle className="w-5 h-5" />
                      Submit Application
                    </>
                  )}
                </button>

                <p className="text-xs text-slate-400 text-center">
                  Applications are automatically approved if the total usage is under 64 cards.
                </p>
              </form>
            </section>

            {/* Quick Stats */}
            <div className="bg-gradient-to-br from-blue-600 to-indigo-700 rounded-2xl p-6 text-white shadow-xl">
              <h3 className="font-bold mb-4 flex items-center gap-2">
                <AlertCircle className="w-4 h-4" />
                Resource Policy
              </h3>
              <ul className="text-sm space-y-3 opacity-90">
                <li className="flex gap-2">
                  <div className="w-1.5 h-1.5 bg-white rounded-full mt-1.5 shrink-0"></div>
                  Total cluster capacity is strictly 64 GPU cards.
                </li>
                <li className="flex gap-2">
                  <div className="w-1.5 h-1.5 bg-white rounded-full mt-1.5 shrink-0"></div>
                  Applications exceeding capacity will be rejected.
                </li>
                <li className="flex gap-2">
                  <div className="w-1.5 h-1.5 bg-white rounded-full mt-1.5 shrink-0"></div>
                  Usage is monitored in real-time.
                </li>
              </ul>
            </div>
          </div>

        </div>
      </main>
    </div>
  );
}
