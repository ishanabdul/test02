import React, { useState, useEffect, createContext, useContext } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  TextInput,
  TouchableOpacity,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

// Types
type UserRole = 'Admin' | 'Designer' | 'Production Lead' | 'Coordinator' | 'Manager';

interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  created_at: string;
  active: boolean;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  login: (email: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  loading: boolean;
}

interface DashboardData {
  today_fittings: any[];
  at_risk_orders: any[];
  overdue_stages: any[];
  stats: {
    active_orders: number;
    total_clients: number;
    today_fittings: number;
    at_risk_orders: number;
  };
}

// Auth Context
const AuthContext = createContext<AuthContextType | null>(null);

const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const API_BASE_URL = Constants.expoConfig?.extra?.EXPO_PUBLIC_BACKEND_URL || process.env.EXPO_PUBLIC_BACKEND_URL;

  useEffect(() => {
    checkAuthState();
  }, []);

  const checkAuthState = async () => {
    try {
      const savedToken = await AsyncStorage.getItem('auth_token');
      const savedUser = await AsyncStorage.getItem('user_data');
      
      if (savedToken && savedUser) {
        setToken(savedToken);
        setUser(JSON.parse(savedUser));
      }
    } catch (error) {
      console.log('Error checking auth state:', error);
    } finally {
      setLoading(false);
    }
  };

  const login = async (email: string, password: string): Promise<boolean> => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email, password }),
      });

      const data = await response.json();

      if (response.ok) {
        setToken(data.access_token);
        setUser(data.user);
        
        await AsyncStorage.setItem('auth_token', data.access_token);
        await AsyncStorage.setItem('user_data', JSON.stringify(data.user));
        
        return true;
      } else {
        Alert.alert('Login Failed', data.detail || 'Invalid credentials');
        return false;
      }
    } catch (error) {
      console.error('Login error:', error);
      Alert.alert('Error', 'Network error. Please try again.');
      return false;
    }
  };

  const logout = async () => {
    try {
      await AsyncStorage.removeItem('auth_token');
      await AsyncStorage.removeItem('user_data');
      setToken(null);
      setUser(null);
    } catch (error) {
      console.log('Logout error:', error);
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, login, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
};

const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

// Components
const LoginScreen: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();

  const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert('Error', 'Please enter both email and password');
      return;
    }

    setLoading(true);
    await login(email, password);
    setLoading(false);
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView 
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardAvoid}
      >
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.loginContainer}>
            <View style={styles.header}>
              <Ionicons name="cut-outline" size={48} color="#6366f1" />
              <Text style={styles.title}>Daryana Couture</Text>
              <Text style={styles.subtitle}>Operations Management</Text>
            </View>

            <View style={styles.form}>
              <View style={styles.inputContainer}>
                <Ionicons name="mail-outline" size={20} color="#6b7280" style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="Work Email"
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                />
              </View>

              <View style={styles.inputContainer}>
                <Ionicons name="lock-closed-outline" size={20} color="#6b7280" style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="Password"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  autoComplete="password"
                />
              </View>

              <TouchableOpacity 
                style={[styles.loginButton, loading && styles.disabledButton]}
                onPress={handleLogin}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="white" />
                ) : (
                  <Text style={styles.loginButtonText}>Sign In</Text>
                )}
              </TouchableOpacity>
            </View>

            <Text style={styles.footer}>
              Secure workspace authentication for couture team members
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const DashboardScreen: React.FC = () => {
  const { user, logout, token } = useAuth();
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const API_BASE_URL = Constants.expoConfig?.extra?.EXPO_PUBLIC_BACKEND_URL || process.env.EXPO_PUBLIC_BACKEND_URL;

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const fetchDashboardData = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/dashboard`, {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      if (response.ok) {
        const data = await response.json();
        setDashboardData(data);
      } else {
        console.error('Failed to fetch dashboard data');
      }
    } catch (error) {
      console.error('Dashboard fetch error:', error);
    } finally {
      setLoading(false);
    }
  };

  const getRoleColor = (role: UserRole): string => {
    const colors = {
      'Admin': '#ef4444',
      'Designer': '#8b5cf6',
      'Production Lead': '#f59e0b',
      'Coordinator': '#10b981',
      'Manager': '#3b82f6'
    };
    return colors[role] || '#6b7280';
  };

  const getGreeting = (): string => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color="#6366f1" />
          <Text style={styles.loadingText}>Loading dashboard...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView style={styles.dashboard}>
        {/* Header */}
        <View style={styles.dashboardHeader}>
          <View>
            <Text style={styles.greeting}>{getGreeting()},</Text>
            <Text style={styles.userName}>{user?.name}</Text>
            <View style={styles.roleContainer}>
              <View style={[styles.roleBadge, { backgroundColor: getRoleColor(user?.role || 'Manager') }]}>
                <Text style={styles.roleText}>{user?.role}</Text>
              </View>
            </View>
          </View>
          <TouchableOpacity onPress={logout} style={styles.logoutButton}>
            <Ionicons name="log-out-outline" size={24} color="#6b7280" />
          </TouchableOpacity>
        </View>

        {/* Stats Cards */}
        {dashboardData && (
          <View style={styles.statsContainer}>
            <View style={styles.statsRow}>
              <View style={[styles.statCard, styles.primaryCard]}>
                <Ionicons name="bag-outline" size={24} color="#6366f1" />
                <Text style={styles.statNumber}>{dashboardData.stats.active_orders}</Text>
                <Text style={styles.statLabel}>Active Orders</Text>
              </View>
              <View style={[styles.statCard, styles.secondaryCard]}>
                <Ionicons name="people-outline" size={24} color="#10b981" />
                <Text style={styles.statNumber}>{dashboardData.stats.total_clients}</Text>
                <Text style={styles.statLabel}>Total Clients</Text>
              </View>
            </View>
            
            <View style={styles.statsRow}>
              <View style={[styles.statCard, styles.warningCard]}>
                <Ionicons name="calendar-outline" size={24} color="#f59e0b" />
                <Text style={styles.statNumber}>{dashboardData.stats.today_fittings}</Text>
                <Text style={styles.statLabel}>Today's Fittings</Text>
              </View>
              <View style={[styles.statCard, styles.dangerCard]}>
                <Ionicons name="warning-outline" size={24} color="#ef4444" />
                <Text style={styles.statNumber}>{dashboardData.stats.at_risk_orders}</Text>
                <Text style={styles.statLabel}>At Risk Orders</Text>
              </View>
            </View>
          </View>
        )}

        {/* Quick Actions */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Quick Actions</Text>
          <View style={styles.actionsGrid}>
            <TouchableOpacity style={styles.actionCard}>
              <Ionicons name="add-circle-outline" size={32} color="#6366f1" />
              <Text style={styles.actionText}>New Order</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionCard}>
              <Ionicons name="person-add-outline" size={32} color="#10b981" />
              <Text style={styles.actionText}>Add Client</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionCard}>
              <Ionicons name="calendar-outline" size={32} color="#f59e0b" />
              <Text style={styles.actionText}>Schedule Fitting</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionCard}>
              <Ionicons name="card-outline" size={32} color="#8b5cf6" />
              <Text style={styles.actionText}>Add Payment</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Today's Fittings */}
        {dashboardData?.today_fittings && dashboardData.today_fittings.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Today's Fittings</Text>
            {dashboardData.today_fittings.slice(0, 3).map((fitting, index) => (
              <View key={index} style={styles.fittingCard}>
                <View style={styles.fittingInfo}>
                  <Text style={styles.fittingTime}>
                    {new Date(fitting.fitting_date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                  <Text style={styles.fittingClient}>Client Fitting</Text>
                  <Text style={styles.fittingStatus}>{fitting.approval_status}</Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color="#6b7280" />
              </View>
            ))}
          </View>
        )}

        {/* At Risk Orders */}
        {dashboardData?.at_risk_orders && dashboardData.at_risk_orders.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Orders Needing Attention</Text>
            {dashboardData.at_risk_orders.slice(0, 3).map((order, index) => (
              <View key={index} style={styles.alertCard}>
                <View style={styles.alertIcon}>
                  <Ionicons name="warning" size={20} color="#ef4444" />
                </View>
                <View style={styles.alertInfo}>
                  <Text style={styles.alertTitle}>{order.title}</Text>
                  <Text style={styles.alertSubtitle}>
                    Due: {new Date(order.due_date).toLocaleDateString()}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color="#6b7280" />
              </View>
            ))}
          </View>
        )}

        {/* Coming Soon Features */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Coming Up Next</Text>
          <View style={styles.comingSoonCard}>
            <Ionicons name="construct-outline" size={24} color="#6b7280" />
            <Text style={styles.comingSoonText}>Production Tracking</Text>
            <Text style={styles.comingSoonSubtext}>One-tap stage updates</Text>
          </View>
          <View style={styles.comingSoonCard}>
            <Ionicons name="mic-outline" size={24} color="#6b7280" />
            <Text style={styles.comingSoonText}>Voice Notes</Text>
            <Text style={styles.comingSoonSubtext}>Speech-to-text for all notes</Text>
          </View>
          <View style={styles.comingSoonCard}>
            <Ionicons name="camera-outline" size={24} color="#6b7280" />
            <Text style={styles.comingSoonText}>Photo Attachments</Text>
            <Text style={styles.comingSoonSubtext}>Visual references and progress</Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

// Main App Component
export default function App() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color="#6366f1" />
          <Text style={styles.loadingText}>Loading...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

const AppContent: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color="#6366f1" />
          <Text style={styles.loadingText}>Loading...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return user ? <DashboardScreen /> : <LoginScreen />;
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  keyboardAvoid: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  centerContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loginContainer: {
    maxWidth: 400,
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    alignItems: 'center',
    marginBottom: 48,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#1f2937',
    marginTop: 16,
  },
  subtitle: {
    fontSize: 16,
    color: '#6b7280',
    marginTop: 4,
  },
  form: {
    gap: 16,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  inputIcon: {
    marginRight: 12,
  },
  input: {
    flex: 1,
    fontSize: 16,
    color: '#1f2937',
  },
  loginButton: {
    backgroundColor: '#6366f1',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 8,
  },
  disabledButton: {
    opacity: 0.7,
  },
  loginButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  footer: {
    textAlign: 'center',
    color: '#6b7280',
    fontSize: 14,
    marginTop: 32,
    lineHeight: 20,
  },
  loadingText: {
    marginTop: 16,
    color: '#6b7280',
    fontSize: 16,
  },
  dashboard: {
    flex: 1,
  },
  dashboardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: 24,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  greeting: {
    fontSize: 16,
    color: '#6b7280',
  },
  userName: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#1f2937',
    marginTop: 4,
  },
  roleContainer: {
    marginTop: 8,
  },
  roleBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 16,
    alignSelf: 'flex-start',
  },
  roleText: {
    color: 'white',
    fontSize: 12,
    fontWeight: '600',
  },
  logoutButton: {
    padding: 8,
  },
  statsContainer: {
    padding: 24,
    gap: 16,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 16,
  },
  statCard: {
    flex: 1,
    backgroundColor: 'white',
    padding: 20,
    borderRadius: 16,
    alignItems: 'center',
  },
  primaryCard: {
    borderLeftWidth: 4,
    borderLeftColor: '#6366f1',
  },
  secondaryCard: {
    borderLeftWidth: 4,
    borderLeftColor: '#10b981',
  },
  warningCard: {
    borderLeftWidth: 4,
    borderLeftColor: '#f59e0b',
  },
  dangerCard: {
    borderLeftWidth: 4,
    borderLeftColor: '#ef4444',
  },
  statNumber: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#1f2937',
    marginTop: 8,
  },
  statLabel: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 4,
    textAlign: 'center',
  },
  section: {
    padding: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#1f2937',
    marginBottom: 16,
  },
  actionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  actionCard: {
    backgroundColor: 'white',
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    width: '48%',
    minHeight: 100,
    justifyContent: 'center',
  },
  actionText: {
    fontSize: 14,
    color: '#1f2937',
    marginTop: 8,
    fontWeight: '500',
    textAlign: 'center',
  },
  fittingCard: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fittingInfo: {
    flex: 1,
  },
  fittingTime: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1f2937',
  },
  fittingClient: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 2,
  },
  fittingStatus: {
    fontSize: 12,
    color: '#f59e0b',
    marginTop: 4,
    fontWeight: '500',
  },
  alertCard: {
    backgroundColor: '#fef2f2',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  alertIcon: {
    marginRight: 12,
  },
  alertInfo: {
    flex: 1,
  },
  alertTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1f2937',
  },
  alertSubtitle: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 2,
  },
  comingSoonCard: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    opacity: 0.6,
  },
  comingSoonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1f2937',
    marginLeft: 12,
    flex: 1,
  },
  comingSoonSubtext: {
    fontSize: 12,
    color: '#6b7280',
    marginLeft: 12,
  },
});