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
  ActivityIndicator,
  FlatList,
  RefreshControl,
  Dimensions,
  Switch,
  Image
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import RNModal from 'react-native-modal';
import * as ImagePicker from 'expo-image-picker';
import DateTimePicker from '@react-native-community/datetimepicker';

// Types
type UserRole = 'Admin' | 'Designer' | 'Production Lead' | 'Coordinator' | 'Manager';
type OrderStatus = 'Active' | 'At Risk' | 'Completed' | 'On Hold';
type ProductionStageStatus = 'Not Started' | 'In Progress' | 'Done';
type ApprovalStatus = 'Pending' | 'Approved' | 'Revision';

interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  created_at: string;
  active: boolean;
}

interface Client {
  id: string;
  name: string;
  phone: string;
  email?: string;
  notes?: string;
  preferences?: string;
  created_at: string;
}

interface Order {
  id: string;
  client_id: string;
  title: string;
  due_date: string;
  status: OrderStatus;
  tags: string[];
  assigned_designer_id?: string;
  assigned_production_lead_id?: string;
  total_amount?: number;
  notes?: string;
  created_at: string;
  created_by_user_id: string;
  ai_risk_flag: boolean;
  ai_tags: string[];
}

interface ProductionStage {
  id: string;
  order_id: string;
  stage_name: string;
  status: ProductionStageStatus;
  assigned_to_user_id?: string;
  started_at?: string;
  completed_at?: string;
  blocker_note?: string;
  created_at: string;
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

const { width } = Dimensions.get('window');
const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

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

// API Hook
const useApi = () => {
  const { token } = useAuth();
  const API_BASE_URL = Constants.expoConfig?.extra?.EXPO_PUBLIC_BACKEND_URL || process.env.EXPO_PUBLIC_BACKEND_URL;

  const apiCall = async (endpoint: string, options: RequestInit = {}) => {
    const response = await fetch(`${API_BASE_URL}/api${endpoint}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
        ...options.headers,
      },
    });

    if (!response.ok) {
      throw new Error(`API Error: ${response.status}`);
    }

    return response.json();
  };

  return { apiCall };
};

// Login Screen
const LoginScreen: React.FC<{ onLogin: (email: string, password: string) => Promise<boolean> }> = ({ onLogin }) => {
  const [email, setEmail] = useState('admin@daryanacouture.com');
  const [password, setPassword] = useState('admin123');
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert('Error', 'Please enter both email and password');
      return;
    }

    setLoading(true);
    await onLogin(email, password);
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

              <Text style={styles.demoNote}>
                Demo Credentials Pre-filled - Just tap "Sign In"
              </Text>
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

// Dashboard Screen
const DashboardScreen: React.FC = () => {
  const { user, logout, token } = useAuth();
  const { apiCall } = useApi();
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [showCreateOrder, setShowCreateOrder] = useState(false);
  const [showCreateClient, setShowCreateClient] = useState(false);
  const [clients, setClients] = useState<Client[]>([]);

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const fetchDashboardData = async () => {
    try {
      const [dashboardData, clientsData] = await Promise.all([
        apiCall('/dashboard'),
        apiCall('/clients')
      ]);
      setDashboardData(dashboardData);
      setClients(clientsData);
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
      <ScrollView 
        style={styles.dashboard}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={fetchDashboardData} />
        }
      >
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
          <View style={styles.quickActionsContainer}>
            <TouchableOpacity 
              style={styles.quickActionButton}
              onPress={() => setShowCreateOrder(true)}
            >
              <Ionicons name="add-circle-outline" size={24} color="#6366f1" />
              <Text style={styles.quickActionText}>New Order</Text>
            </TouchableOpacity>
            <TouchableOpacity 
              style={styles.quickActionButton}
              onPress={() => setShowCreateClient(true)}
            >
              <Ionicons name="person-add-outline" size={24} color="#10b981" />
              <Text style={styles.quickActionText}>New Client</Text>
            </TouchableOpacity>
          </View>
        </View>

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

        {/* AI Insights */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>AI Insights</Text>
          <View style={styles.insightCard}>
            <Ionicons name="bulb-outline" size={24} color="#f59e0b" />
            <Text style={styles.insightText}>
              Orders with 'Heavy Work' tag take 15% longer on average. Consider adding buffer days.
            </Text>
          </View>
          <View style={styles.insightCard}>
            <Ionicons name="trending-up-outline" size={24} color="#10b981" />
            <Text style={styles.insightText}>
              Production efficiency improved 12% this month with new stage tracking.
            </Text>
          </View>
        </View>
      </ScrollView>

      {/* Create Order Modal */}
      <AddOrderModal 
        visible={showCreateOrder} 
        onClose={() => setShowCreateOrder(false)}
        onAdd={() => {
          setShowCreateOrder(false);
          fetchDashboardData();
        }}
        clients={clients}
      />

      {/* Create Client Modal */}
      <AddClientModal 
        visible={showCreateClient} 
        onClose={() => setShowCreateClient(false)}
        onAdd={() => {
          setShowCreateClient(false);
          fetchDashboardData();
        }}
      />
    </SafeAreaView>
  );
};

// Clients Screen
const ClientsScreen: React.FC = () => {
  const { apiCall } = useApi();
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    fetchClients();
  }, []);

  const fetchClients = async () => {
    try {
      const data = await apiCall('/clients');
      setClients(data);
    } catch (error) {
      console.error('Error fetching clients:', error);
      Alert.alert('Error', 'Failed to fetch clients');
    } finally {
      setLoading(false);
    }
  };

  const filteredClients = clients.filter(client => 
    client.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    client.phone.includes(searchQuery) ||
    (client.email && client.email.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const renderClient = ({ item }: { item: Client }) => (
    <TouchableOpacity 
      style={styles.clientCard}
      onPress={() => Alert.alert('Client Details', `Name: ${item.name}\nPhone: ${item.phone}${item.email ? `\nEmail: ${item.email}` : ''}${item.preferences ? `\nPreferences: ${item.preferences}` : ''}${item.notes ? `\nNotes: ${item.notes}` : ''}`)}
    >
      <View style={styles.clientInfo}>
        <Text style={styles.clientName}>{item.name}</Text>
        <Text style={styles.clientPhone}>{item.phone}</Text>
        {item.email && <Text style={styles.clientEmail}>{item.email}</Text>}
        {item.preferences && (
          <Text style={styles.clientPreferences} numberOfLines={1}>
            {item.preferences}
          </Text>
        )}
      </View>
      <Ionicons name="chevron-forward" size={20} color="#6b7280" />
    </TouchableOpacity>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color="#6366f1" />
          <Text style={styles.loadingText}>Loading clients...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.screenHeader}>
        <Text style={styles.screenTitle}>Clients</Text>
        <TouchableOpacity 
          style={styles.addButton}
          onPress={() => setShowAddModal(true)}
        >
          <Ionicons name="add" size={24} color="white" />
        </TouchableOpacity>
      </View>

      {/* Search */}
      <View style={styles.searchContainer}>
        <Ionicons name="search-outline" size={20} color="#6b7280" style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search clients..."
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
      </View>

      {/* Client List */}
      <FlatList
        data={filteredClients}
        renderItem={renderClient}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={fetchClients} />
        }
        contentContainerStyle={styles.listContainer}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Ionicons name="people-outline" size={48} color="#6b7280" />
            <Text style={styles.emptyStateText}>No clients found</Text>
            <Text style={styles.emptyStateSubtext}>Add your first client to get started</Text>
          </View>
        }
      />

      {/* Add Client Modal */}
      <AddClientModal 
        visible={showAddModal} 
        onClose={() => setShowAddModal(false)}
        onAdd={fetchClients}
      />
    </SafeAreaView>
  );
};

// Add Client Modal
const AddClientModal: React.FC<{
  visible: boolean;
  onClose: () => void;
  onAdd: () => void;
}> = ({ visible, onClose, onAdd }) => {
  const { apiCall } = useApi();
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    email: '',
    notes: '',
    preferences: ''
  });
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    if (!formData.name.trim() || !formData.phone.trim()) {
      Alert.alert('Error', 'Name and phone are required');
      return;
    }

    setLoading(true);
    try {
      await apiCall('/clients', {
        method: 'POST',
        body: JSON.stringify({
          name: formData.name.trim(),
          phone: formData.phone.trim(),
          email: formData.email.trim() || null,
          notes: formData.notes.trim() || null,
          preferences: formData.preferences.trim() || null
        })
      });

      Alert.alert('Success', 'Client added successfully');
      setFormData({ name: '', phone: '', email: '', notes: '', preferences: '' });
      onAdd();
      onClose();
    } catch (error) {
      console.error('Error adding client:', error);
      Alert.alert('Error', 'Failed to add client');
    } finally {
      setLoading(false);
    }
  };

  return (
    <RNModal
      isVisible={visible}
      onBackdropPress={onClose}
      style={styles.modal}
    >
      <View style={styles.modalContent}>
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle}>Add New Client</Text>
          <TouchableOpacity onPress={onClose}>
            <Ionicons name="close" size={24} color="#6b7280" />
          </TouchableOpacity>
        </View>

        <ScrollView style={styles.modalBody}>
          <View style={styles.formGroup}>
            <Text style={styles.label}>Name *</Text>
            <TextInput
              style={styles.textInput}
              placeholder="Enter client name"
              value={formData.name}
              onChangeText={(text) => setFormData({...formData, name: text})}
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Phone *</Text>
            <TextInput
              style={styles.textInput}
              placeholder="Enter phone number"
              value={formData.phone}
              onChangeText={(text) => setFormData({...formData, phone: text})}
              keyboardType="phone-pad"
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.textInput}
              placeholder="Enter email address"
              value={formData.email}
              onChangeText={(text) => setFormData({...formData, email: text})}
              keyboardType="email-address"
              autoCapitalize="none"
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Preferences</Text>
            <TextInput
              style={[styles.textInput, styles.multilineInput]}
              placeholder="Style preferences, favorite colors, etc."
              value={formData.preferences}
              onChangeText={(text) => setFormData({...formData, preferences: text})}
              multiline
              numberOfLines={3}
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Notes</Text>
            <TextInput
              style={[styles.textInput, styles.multilineInput]}
              placeholder="Additional notes about the client"
              value={formData.notes}
              onChangeText={(text) => setFormData({...formData, notes: text})}
              multiline
              numberOfLines={3}
            />
          </View>
        </ScrollView>

        <View style={styles.modalFooter}>
          <TouchableOpacity 
            style={styles.cancelButton}
            onPress={onClose}
          >
            <Text style={styles.cancelButtonText}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity 
            style={[styles.submitButton, loading && styles.disabledButton]}
            onPress={handleSubmit}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="white" size="small" />
            ) : (
              <Text style={styles.submitButtonText}>Add Client</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </RNModal>
  );
};

// Orders Screen
const OrdersScreen: React.FC = () => {
  const { apiCall } = useApi();
  const [orders, setOrders] = useState<Order[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [filter, setFilter] = useState<'all' | 'active' | 'at-risk' | 'completed'>('active');

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      const [ordersData, clientsData] = await Promise.all([
        apiCall('/orders'),
        apiCall('/clients')
      ]);
      setOrders(ordersData);
      setClients(clientsData);
    } catch (error) {
      console.error('Error fetching data:', error);
      Alert.alert('Error', 'Failed to fetch data');
    } finally {
      setLoading(false);
    }
  };

  const getClientName = (clientId: string) => {
    const client = clients.find(c => c.id === clientId);
    return client?.name || 'Unknown Client';
  };

  const getStatusColor = (status: OrderStatus) => {
    const colors = {
      'Active': '#10b981',
      'At Risk': '#ef4444',
      'Completed': '#6b7280',
      'On Hold': '#f59e0b'
    };
    return colors[status] || '#6b7280';
  };

  const filteredOrders = orders.filter(order => {
    if (filter === 'all') return true;
    if (filter === 'active') return order.status === 'Active';
    if (filter === 'at-risk') return order.status === 'At Risk' || order.ai_risk_flag;
    if (filter === 'completed') return order.status === 'Completed';
    return true;
  });

  const renderOrder = ({ item }: { item: Order }) => (
    <TouchableOpacity 
      style={styles.orderCard}
      onPress={() => Alert.alert('Order Details', `Title: ${item.title}\nClient: ${getClientName(item.client_id)}\nStatus: ${item.status}\nDue Date: ${new Date(item.due_date).toLocaleDateString()}${item.total_amount ? `\nAmount: $${item.total_amount.toFixed(2)}` : ''}${item.notes ? `\nNotes: ${item.notes}` : ''}${item.ai_tags.length > 0 ? `\nTags: ${item.ai_tags.join(', ')}` : ''}${item.ai_risk_flag ? '\n⚠️ AI Risk Flag: Yes' : ''}`)}
    >
      <View style={styles.orderHeader}>
        <Text style={styles.orderTitle} numberOfLines={2}>{item.title}</Text>
        <View style={[styles.statusBadge, { backgroundColor: getStatusColor(item.status) }]}>
          <Text style={styles.statusText}>{item.status}</Text>
        </View>
      </View>
      
      <Text style={styles.orderClient}>{getClientName(item.client_id)}</Text>
      
      <View style={styles.orderDetails}>
        <View style={styles.orderMeta}>
          <Ionicons name="calendar-outline" size={16} color="#6b7280" />
          <Text style={styles.orderDate}>
            Due: {new Date(item.due_date).toLocaleDateString()}
          </Text>
        </View>
        {item.total_amount && (
          <Text style={styles.orderAmount}>${item.total_amount.toFixed(2)}</Text>
        )}
      </View>
      
      {item.ai_tags.length > 0 && (
        <View style={styles.tagsContainer}>
          {item.ai_tags.slice(0, 3).map((tag, index) => (
            <View key={index} style={styles.tag}>
              <Text style={styles.tagText}>{tag}</Text>
            </View>
          ))}
          {item.ai_risk_flag && (
            <View style={styles.riskTag}>
              <Ionicons name="warning" size={12} color="#ef4444" />
              <Text style={styles.riskTagText}>AI Risk</Text>
            </View>
          )}
        </View>
      )}
    </TouchableOpacity>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color="#6366f1" />
          <Text style={styles.loadingText}>Loading orders...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.screenHeader}>
        <Text style={styles.screenTitle}>Orders</Text>
        <TouchableOpacity 
          style={styles.addButton}
          onPress={() => setShowAddModal(true)}
        >
          <Ionicons name="add" size={24} color="white" />
        </TouchableOpacity>
      </View>

      {/* Filters */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filtersContainer}>
        {[{ key: 'active', label: 'Active' }, { key: 'at-risk', label: 'At Risk' }, { key: 'completed', label: 'Completed' }, { key: 'all', label: 'All' }].map((filterOption) => (
          <TouchableOpacity
            key={filterOption.key}
            style={[
              styles.filterButton,
              filter === filterOption.key && styles.activeFilterButton
            ]}
            onPress={() => setFilter(filterOption.key as any)}
          >
            <Text style={[
              styles.filterText,
              filter === filterOption.key && styles.activeFilterText
            ]}>
              {filterOption.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Orders List */}
      <FlatList
        data={filteredOrders}
        renderItem={renderOrder}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={fetchData} />
        }
        contentContainerStyle={styles.listContainer}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Ionicons name="receipt-outline" size={48} color="#6b7280" />
            <Text style={styles.emptyStateText}>No orders found</Text>
            <Text style={styles.emptyStateSubtext}>Create your first order to get started</Text>
          </View>
        }
      />

      {/* Add Order Modal */}
      <AddOrderModal 
        visible={showAddModal} 
        onClose={() => setShowAddModal(false)}
        onAdd={fetchData}
        clients={clients}
      />
    </SafeAreaView>
  );
};

// Add Order Modal
const AddOrderModal: React.FC<{
  visible: boolean;
  onClose: () => void;
  onAdd: () => void;
  clients: Client[];
}> = ({ visible, onClose, onAdd, clients }) => {
  const { apiCall } = useApi();
  const [formData, setFormData] = useState({
    client_id: '',
    title: '',
    due_date: new Date(),
    total_amount: '',
    notes: ''
  });
  const [loading, setLoading] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);

  const handleSubmit = async () => {
    if (!formData.client_id || !formData.title.trim()) {
      Alert.alert('Error', 'Client and title are required');
      return;
    }

    setLoading(true);
    try {
      await apiCall('/orders', {
        method: 'POST',
        body: JSON.stringify({
          client_id: formData.client_id,
          title: formData.title.trim(),
          due_date: formData.due_date.toISOString(),
          total_amount: formData.total_amount ? parseFloat(formData.total_amount) : null,
          notes: formData.notes.trim() || null
        })
      });

      Alert.alert('Success', 'Order created successfully with AI analysis');
      setFormData({ client_id: '', title: '', due_date: new Date(), total_amount: '', notes: '' });
      onAdd();
      onClose();
    } catch (error) {
      console.error('Error creating order:', error);
      Alert.alert('Error', 'Failed to create order');
    } finally {
      setLoading(false);
    }
  };

  return (
    <RNModal
      isVisible={visible}
      onBackdropPress={onClose}
      style={styles.modal}
    >
      <View style={styles.modalContent}>
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle}>Create New Order</Text>
          <TouchableOpacity onPress={onClose}>
            <Ionicons name="close" size={24} color="#6b7280" />
          </TouchableOpacity>
        </View>

        <ScrollView style={styles.modalBody}>
          <View style={styles.formGroup}>
            <Text style={styles.label}>Client *</Text>
            <View style={styles.pickerContainer}>
              <TouchableOpacity 
                style={styles.textInput}
                onPress={() => setShowClientPicker(true)}
              >
                <Text style={formData.client_id ? styles.pickerText : styles.pickerPlaceholder}>
                  {formData.client_id ? clients.find(c => c.id === formData.client_id)?.name : 'Select a client'}
                </Text>
                <Ionicons name="chevron-down" size={20} color="#6b7280" />
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Order Title *</Text>
            <TextInput
              style={styles.textInput}
              placeholder="e.g., Wedding dress with lace details"
              value={formData.title}
              onChangeText={(text) => setFormData({...formData, title: text})}
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Due Date *</Text>
            <TouchableOpacity 
              style={styles.textInput}
              onPress={() => setShowDatePicker(true)}
            >
              <Text style={styles.pickerText}>
                {formData.due_date.toDateString()}
              </Text>
              <Ionicons name="calendar-outline" size={20} color="#6b7280" />
            </TouchableOpacity>
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Total Amount</Text>
            <TextInput
              style={styles.textInput}
              placeholder="0.00"
              value={formData.total_amount}
              onChangeText={(text) => setFormData({...formData, total_amount: text})}
              keyboardType="numeric"
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Notes</Text>
            <TextInput
              style={[styles.textInput, styles.multilineInput]}
              placeholder="Special requirements, design details, etc."
              value={formData.notes}
              onChangeText={(text) => setFormData({...formData, notes: text})}
              multiline
              numberOfLines={4}
            />
          </View>

          <View style={styles.aiNote}>
            <Ionicons name="bulb-outline" size={20} color="#f59e0b" />
            <Text style={styles.aiNoteText}>
              AI will automatically analyze this order for complexity, risk assessment, and suggested tags.
            </Text>
          </View>
        </ScrollView>

        <View style={styles.modalFooter}>
          <TouchableOpacity 
            style={styles.cancelButton}
            onPress={onClose}
          >
            <Text style={styles.cancelButtonText}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity 
            style={[styles.submitButton, loading && styles.disabledButton]}
            onPress={handleSubmit}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="white" size="small" />
            ) : (
              <Text style={styles.submitButtonText}>Create Order</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* Client Picker Modal */}
      <RNModal
        isVisible={showClientPicker}
        onBackdropPress={() => setShowClientPicker(false)}
        style={styles.modal}
      >
        <View style={styles.modalContent}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Select Client</Text>
            <TouchableOpacity onPress={() => setShowClientPicker(false)}>
              <Ionicons name="close" size={24} color="#6b7280" />
            </TouchableOpacity>
          </View>
          
          <ScrollView style={styles.modalBody}>
            {clients.map((client) => (
              <TouchableOpacity
                key={client.id}
                style={styles.clientPickerItem}
                onPress={() => {
                  setFormData({...formData, client_id: client.id});
                  setShowClientPicker(false);
                }}
              >
                <View>
                  <Text style={styles.clientPickerName}>{client.name}</Text>
                  <Text style={styles.clientPickerPhone}>{client.phone}</Text>
                </View>
                {formData.client_id === client.id && (
                  <Ionicons name="checkmark" size={24} color="#6366f1" />
                )}
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </RNModal>

      {/* Date Picker */}
      {showDatePicker && (
        <DateTimePicker
          value={formData.due_date}
          mode="date"
          display="default"
          onChange={(event, selectedDate) => {
            setShowDatePicker(false);
            if (selectedDate) {
              setFormData({...formData, due_date: selectedDate});
            }
          }}
          minimumDate={new Date()}
        />
      )}
    </RNModal>
  );
};

// Production Screen
const ProductionScreen: React.FC = () => {
  const { user } = useAuth();
  const { apiCall } = useApi();
  const [orders, setOrders] = useState<Order[]>([]);
  const [stages, setStages] = useState<ProductionStage[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      const ordersData = await apiCall('/orders?status=Active');
      setOrders(ordersData);
      
      // Fetch stages for all orders
      const allStages = [];
      for (const order of ordersData) {
        const orderStages = await apiCall(`/orders/${order.id}/stages`);
        allStages.push(...orderStages);
      }
      setStages(allStages);
    } catch (error) {
      console.error('Error fetching production data:', error);
    } finally {
      setLoading(false);
    }
  };

  const updateStageStatus = async (stageId: string, status: ProductionStageStatus) => {
    try {
      await apiCall(`/stages/${stageId}/status?status=${status}`, {
        method: 'PUT'
      });
      await fetchData();
      Alert.alert('Success', 'Stage updated successfully');
    } catch (error) {
      console.error('Error updating stage:', error);
      Alert.alert('Error', 'Failed to update stage');
    }
  };

  const getStageColor = (status: ProductionStageStatus) => {
    const colors = {
      'Not Started': '#6b7280',
      'In Progress': '#f59e0b',
      'Done': '#10b981'
    };
    return colors[status];
  };

  const canUpdateStage = () => {
    return user?.role === 'Admin' || user?.role === 'Production Lead';
  };

  const renderOrderStages = ({ item }: { item: Order }) => {
    const orderStages = stages.filter(stage => stage.order_id === item.id);
    
    return (
      <View style={styles.productionCard}>
        <View style={styles.productionHeader}>
          <Text style={styles.productionTitle} numberOfLines={2}>{item.title}</Text>
          <Text style={styles.productionDueDate}>
            Due: {new Date(item.due_date).toLocaleDateString()}
          </Text>
        </View>
        
        <View style={styles.stagesContainer}>
          {orderStages.map((stage) => (
            <TouchableOpacity
              key={stage.id}
              style={[
                styles.stageItem,
                { backgroundColor: getStageColor(stage.status) }
              ]}
              onPress={() => {
                if (canUpdateStage()) {
                  const nextStatus = 
                    stage.status === 'Not Started' ? 'In Progress' :
                    stage.status === 'In Progress' ? 'Done' :
                    'Not Started';
                  updateStageStatus(stage.id, nextStatus);
                }
              }}
              disabled={!canUpdateStage()}
            >
              <Text style={styles.stageName}>{stage.stage_name}</Text>
              <Text style={styles.stageStatus}>{stage.status}</Text>
              {stage.status === 'In Progress' && (
                <Ionicons name="time-outline" size={16} color="white" />
              )}
              {stage.status === 'Done' && (
                <Ionicons name="checkmark-circle" size={16} color="white" />
              )}
            </TouchableOpacity>
          ))}
        </View>
      </View>
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color="#6366f1" />
          <Text style={styles.loadingText}>Loading production data...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.screenHeader}>
        <Text style={styles.screenTitle}>Production Tracking</Text>
        {!canUpdateStage() && (
          <Text style={styles.readOnlyBadge}>Read Only</Text>
        )}
      </View>

      {canUpdateStage() && (
        <View style={styles.instructionBanner}>
          <Ionicons name="information-circle-outline" size={20} color="#6366f1" />
          <Text style={styles.instructionText}>
            Tap stages to cycle: Not Started → In Progress → Done
          </Text>
        </View>
      )}

      <FlatList
        data={orders}
        renderItem={renderOrderStages}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={fetchData} />
        }
        contentContainerStyle={styles.listContainer}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Ionicons name="construct-outline" size={48} color="#6b7280" />
            <Text style={styles.emptyStateText}>No active orders</Text>
            <Text style={styles.emptyStateSubtext}>Orders will appear here when they're created</Text>
          </View>
        }
      />
    </SafeAreaView>
  );
};

// Settings Screen
const SettingsScreen: React.FC = () => {
  const { user, logout } = useAuth();

  const settingsOptions = [
    {
      id: 'profile',
      title: 'Profile Settings',
      icon: 'person-outline',
      onPress: () => Alert.alert('Coming Soon', 'Profile settings will be available in the next update')
    },
    {
      id: 'notifications',
      title: 'Notification Settings',
      icon: 'notifications-outline',
      onPress: () => Alert.alert('Coming Soon', 'Notification settings will be available in the next update')
    },
    {
      id: 'backup',
      title: 'Data Backup',
      icon: 'cloud-upload-outline',
      onPress: () => Alert.alert('Coming Soon', 'Data backup will be available in the next update')
    }];

  if (user?.role === 'Admin') {
    settingsOptions.unshift({
      id: 'users',
      title: 'Manage Users',
      icon: 'people-outline',
      onPress: () => Alert.alert('Coming Soon', 'User management will be available in the next update')
    });
  }

  const handleLogout = () => {
    Alert.alert(
      'Logout',
      'Are you sure you want to logout?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Logout', onPress: logout, style: 'destructive' }
      ]
    );
  };

  const renderSettingItem = ({ item }: { item: any }) => (
    <TouchableOpacity style={styles.settingItem} onPress={item.onPress}>
      <View style={styles.settingItemContent}>
        <Ionicons name={item.icon} size={24} color="#6366f1" />
        <Text style={styles.settingItemTitle}>{item.title}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color="#6b7280" />
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.screenTitle}>Settings</Text>

      {/* User Profile */}
      <View style={styles.profileSection}>
        <View style={styles.profileInfo}>
          <View style={styles.avatarContainer}>
            <Text style={styles.avatarText}>{user?.name.charAt(0)}</Text>
          </View>
          <View>
            <Text style={styles.profileName}>{user?.name}</Text>
            <Text style={styles.profileRole}>{user?.role}</Text>
            <Text style={styles.profileEmail}>{user?.email}</Text>
          </View>
        </View>
      </View>

      {/* Settings Options */}
      <FlatList
        data={settingsOptions}
        renderItem={renderSettingItem}
        keyExtractor={(item) => item.id}
        style={styles.settingsList}
      />

      {/* Logout Button */}
      <TouchableOpacity style={styles.logoutButtonLarge} onPress={handleLogout}>
        <Ionicons name="log-out-outline" size={24} color="#ef4444" />
        <Text style={styles.logoutButtonText}>Logout</Text>
      </TouchableOpacity>

      {/* App Info */}
      <View style={styles.appInfo}>
        <Text style={styles.appInfoText}>Daryana Couture Ops v1.0</Text>
        <Text style={styles.appInfoText}>Built with ❤️ for couture excellence</Text>
      </View>
    </SafeAreaView>
  );
};

// Main Navigation
const MainTabs: React.FC = () => {
  const { user } = useAuth();

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          let iconName: keyof typeof Ionicons.glyphMap;

          if (route.name === 'Dashboard') {
            iconName = focused ? 'home' : 'home-outline';
          } else if (route.name === 'Clients') {
            iconName = focused ? 'people' : 'people-outline';
          } else if (route.name === 'Orders') {
            iconName = focused ? 'receipt' : 'receipt-outline';
          } else if (route.name === 'Production') {
            iconName = focused ? 'construct' : 'construct-outline';
          } else {
            iconName = focused ? 'settings' : 'settings-outline';
          }

          return <Ionicons name={iconName} size={size} color={color} />;
        },
        tabBarActiveTintColor: '#6366f1',
        tabBarInactiveTintColor: '#6b7280',
        headerShown: false,
        tabBarStyle: {
          backgroundColor: 'white',
          borderTopColor: '#e5e7eb',
          paddingBottom: Platform.OS === 'ios' ? 20 : 5,
          height: Platform.OS === 'ios' ? 85 : 60
        }
      })}
    >
      <Tab.Screen name="Dashboard" component={DashboardScreen} />
      <Tab.Screen name="Clients" component={ClientsScreen} />
      <Tab.Screen name="Orders" component={OrdersScreen} />
      {(user?.role === 'Admin' || user?.role === 'Production Lead') && (
        <Tab.Screen name="Production" component={ProductionScreen} />
      )}
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
};

// App Content
const AppContent: React.FC = () => {
  const { user, login, loading } = useAuth();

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

  return user ? (
    <NavigationContainer>
      <MainTabs />
    </NavigationContainer>
  ) : (
    <LoginScreen onLogin={login} />
  );
};

// Main App Component
export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

// Styles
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
  demoNote: {
    textAlign: 'center',
    color: '#10b981',
    fontSize: 14,
    marginTop: 8,
    fontWeight: '500',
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
  insightCard: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderLeftWidth: 4,
    borderLeftColor: '#f59e0b',
  },
  insightText: {
    fontSize: 14,
    color: '#1f2937',
    marginLeft: 12,
    flex: 1,
    lineHeight: 20,
  },
  screenHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 24,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  screenTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#1f2937',
    margin: 24,
  },
  addButton: {
    backgroundColor: '#6366f1',
    borderRadius: 20,
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    margin: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  searchIcon: {
    marginRight: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    color: '#1f2937',
  },
  listContainer: {
    padding: 16,
  },
  clientCard: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  clientInfo: {
    flex: 1,
  },
  clientName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1f2937',
  },
  clientPhone: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 2,
  },
  clientEmail: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 2,
  },
  clientPreferences: {
    fontSize: 12,
    color: '#8b5cf6',
    marginTop: 4,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
  },
  emptyStateText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#6b7280',
    marginTop: 16,
  },
  emptyStateSubtext: {
    fontSize: 14,
    color: '#9ca3af',
    marginTop: 8,
    textAlign: 'center',
  },
  modal: {
    justifyContent: 'flex-end',
    margin: 0,
  },
  modalContent: {
    backgroundColor: 'white',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 24,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#1f2937',
  },
  modalBody: {
    padding: 24,
  },
  formGroup: {
    marginBottom: 20,
  },
  label: {
    fontSize: 16,
    fontWeight: '500',
    color: '#1f2937',
    marginBottom: 8,
  },
  textInput: {
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 16,
    color: '#1f2937',
    backgroundColor: 'white',
  },
  multilineInput: {
    height: 80,
    textAlignVertical: 'top',
  },
  pickerContainer: {
    position: 'relative',
  },
  pickerText: {
    color: '#1f2937',
  },
  pickerPlaceholder: {
    color: '#6b7280',
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 24,
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
  },
  cancelButton: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    marginRight: 12,
  },
  cancelButtonText: {
    color: '#6b7280',
    fontSize: 16,
    fontWeight: '500',
  },
  submitButton: {
    flex: 2,
    backgroundColor: '#6366f1',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  submitButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  filtersContainer: {
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  filterButton: {
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: 'white',
    marginRight: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  activeFilterButton: {
    backgroundColor: '#6366f1',
    borderColor: '#6366f1',
  },
  filterText: {
    fontSize: 14,
    color: '#6b7280',
    fontWeight: '500',
  },
  activeFilterText: {
    color: 'white',
  },
  orderCard: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
  },
  orderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  orderTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1f2937',
    flex: 1,
    marginRight: 12,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    color: 'white',
    fontSize: 12,
    fontWeight: '600',
  },
  orderClient: {
    fontSize: 14,
    color: '#6b7280',
    marginBottom: 8,
  },
  orderDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  orderMeta: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  orderDate: {
    fontSize: 14,
    color: '#6b7280',
    marginLeft: 6,
  },
  orderAmount: {
    fontSize: 16,
    fontWeight: '600',
    color: '#10b981',
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 8,
  },
  tag: {
    backgroundColor: '#e0e7ff',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginRight: 6,
    marginBottom: 4,
  },
  tagText: {
    fontSize: 12,
    color: '#6366f1',
    fontWeight: '500',
  },
  riskTag: {
    backgroundColor: '#fee2e2',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginRight: 6,
    marginBottom: 4,
    flexDirection: 'row',
    alignItems: 'center',
  },
  riskTagText: {
    fontSize: 12,
    color: '#ef4444',
    fontWeight: '500',
    marginLeft: 4,
  },
  aiNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#fffbeb',
    padding: 12,
    borderRadius: 8,
    marginTop: 8,
  },
  aiNoteText: {
    fontSize: 14,
    color: '#92400e',
    marginLeft: 8,
    flex: 1,
    lineHeight: 20,
  },
  productionCard: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
  },
  productionHeader: {
    marginBottom: 16,
  },
  productionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1f2937',
    marginBottom: 4,
  },
  productionDueDate: {
    fontSize: 14,
    color: '#ef4444',
    fontWeight: '500',
  },
  stagesContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  stageItem: {
    flex: 1,
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginHorizontal: 2,
  },
  stageName: {
    color: 'white',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 4,
  },
  stageStatus: {
    color: 'white',
    fontSize: 10,
    textAlign: 'center',
  },
  readOnlyBadge: {
    backgroundColor: '#f3f4f6',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    fontSize: 12,
    color: '#6b7280',
    fontWeight: '500',
  },
  instructionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#eff6ff',
    padding: 12,
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 8,
  },
  instructionText: {
    fontSize: 14,
    color: '#1d4ed8',
    marginLeft: 8,
    flex: 1,
  },
  profileSection: {
    backgroundColor: 'white',
    margin: 16,
    borderRadius: 12,
    padding: 20,
  },
  profileInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarContainer: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#6366f1',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  avatarText: {
    color: 'white',
    fontSize: 24,
    fontWeight: 'bold',
  },
  profileName: {
    fontSize: 18,
    fontWeight: '600',
    color: '#1f2937',
  },
  profileRole: {
    fontSize: 14,
    color: '#6366f1',
    fontWeight: '500',
    marginTop: 2,
  },
  profileEmail: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 2,
  },
  settingsList: {
    margin: 16,
  },
  settingItem: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  settingItemContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  settingItemTitle: {
    fontSize: 16,
    color: '#1f2937',
    marginLeft: 16,
  },
  logoutButtonLarge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'white',
    margin: 16,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  logoutButtonText: {
    fontSize: 16,
    color: '#ef4444',
    fontWeight: '600',
    marginLeft: 8,
  },
  appInfo: {
    alignItems: 'center',
    padding: 24,
  },
  appInfoText: {
    fontSize: 14,
    color: '#6b7280',
    textAlign: 'center',
    marginBottom: 4,
  },
  quickActionsContainer: {
    flexDirection: 'row',
    gap: 16,
  },
  quickActionButton: {
    flex: 1,
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  quickActionText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1f2937',
    marginTop: 8,
  },
  clientPickerItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  clientPickerName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1f2937',
  },
  clientPickerPhone: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 2,
  },
});