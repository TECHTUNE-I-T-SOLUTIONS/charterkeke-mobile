import * as SecureStore from 'expo-secure-store';
import { jwtDecode } from 'jwt-decode';
import { apiService } from './api';
import { cacheService } from './cache';

interface TokenPayload {
  sub: string;
  email: string;
  role: string;
  iat: number;
  exp: number;
}

const SESSION_LIFESPAN_MS = 365 * 2 * 24 * 60 * 60 * 1000; // 2 years
const REFRESH_WINDOW_MS = 30 * 24 * 60 * 60 * 1000; // Refresh during the final month

class AuthService {
  private currentUser: any = null;
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private tokenExpiryTime: number | null = null;

  async initialize(): Promise<void> {
    try {
      let accessToken: string | null = null;
      let refreshToken: string | null = null;

      const storedTokens = await SecureStore.getItemAsync('tokens');
      if (storedTokens) {
        try {
          const parsed = JSON.parse(storedTokens);
          accessToken = parsed?.accessToken ?? null;
          refreshToken = parsed?.refreshToken ?? null;
        } catch {
          // Corrupt blob — fall through to the individual keys below.
        }
      }

      // Older installs only wrote the individual keys, so restore from those too.
      if (!accessToken) accessToken = await SecureStore.getItemAsync('authToken');
      if (!refreshToken) refreshToken = await SecureStore.getItemAsync('refreshToken');

      if (accessToken) {
        await this.setTokens(accessToken, refreshToken ?? '');
      }

      const cachedUser = await cacheService.getUser();
      if (cachedUser) {
        this.currentUser = cachedUser;
      }
    } catch (error) {
      console.error('Error initializing auth:', error);
    }
  }

  async login(emailOrPhone: string, password: string): Promise<any> {
    try {
      const response = await apiService.login(emailOrPhone, password);
      await this.handleAuthResponse(response);
      return response.user;
    } catch (error) {
      console.error('Login failed:', error);
      throw error;
    }
  }

  async signup(payload: any): Promise<any> {
    try {
      const response = await apiService.signup(payload);
      await this.handleAuthResponse(response);
      return response.user;
    } catch (error) {
      console.error('Signup failed:', error);
      throw error;
    }
  }

  private async handleAuthResponse(response: any): Promise<void> {
    if (response.token && response.refreshToken) {
      await this.setTokens(response.token, response.refreshToken);
    }
    if (response.user) {
      this.currentUser = response.user;
      await cacheService.saveUser(response.user);
    }
  }

  async setTokens(accessToken: string, refreshToken: string): Promise<void> {
    this.accessToken = accessToken;
    this.refreshToken = refreshToken;
    await SecureStore.setItemAsync('tokens', JSON.stringify({ accessToken, refreshToken }));
    await SecureStore.setItemAsync('authToken', accessToken);
    await SecureStore.setItemAsync('refreshToken', refreshToken);

    // The server is the authority on whether this session is still alive: it
    // answers 401, and the API layer refreshes (or signs the user out) from there.
    // Reading a short-lived JWT `exp` here used to expire the *local* session
    // long before the server did, which is what kept forcing a fresh login.
    this.tokenExpiryTime = Date.now() + SESSION_LIFESPAN_MS;

    try {
      const decoded = jwtDecode<TokenPayload>(accessToken);
      console.log(
        `[AUTH-SERVICE] Session stored (server token exp: ${new Date(decoded.exp * 1000).toISOString()}, local session kept for 2 years)`
      );
    } catch {
      console.log('[AUTH-SERVICE] Session stored (opaque token, kept for 2 years)');
    }
  }

  async logout(): Promise<void> {
    try {
      // First, call the server logout endpoint to clean up backend resources
      // (push subscriptions, etc.) before clearing local state.
      await apiService.logout();
    } catch (error) {
      console.warn('⚠️  [AUTH-SERVICE] Server logout failed; proceeding with local cleanup only.', error);
    }

    // Clear local session data regardless of server call success/failure.
    this.currentUser = null;
    this.accessToken = null;
    this.refreshToken = null;
    await SecureStore.deleteItemAsync('tokens');
    await SecureStore.deleteItemAsync('authToken');
    await SecureStore.deleteItemAsync('refreshToken');
    await cacheService.clearUser();
    console.log('✅ [AUTH-SERVICE] Local user data cleared');
  }

  getCurrentUser(): any {
    return this.currentUser;
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  isAuthenticated(): boolean {
    return !!this.accessToken && !this.isTokenExpired();
  }

  /**
   * Check if token is expired
   */
  isTokenExpired(): boolean {
    if (!this.tokenExpiryTime) return true;
    return Date.now() >= this.tokenExpiryTime;
  }

  /**
   * Check if token should be refreshed
   */
  shouldRefreshToken(): boolean {
    if (!this.tokenExpiryTime) return true;
    const timeUntilExpiry = this.tokenExpiryTime - Date.now();
    return timeUntilExpiry < REFRESH_WINDOW_MS;
  }

  /**
   * Refresh access token
   */
  async refreshAccessToken(): Promise<boolean> {
    try {
      if (!this.refreshToken) {
        return false;
      }

      const response = await fetch(`${process.env.EXPO_PUBLIC_API_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: this.refreshToken }),
      });

      if (!response.ok) {
        return false;
      }

      const data = await response.json();
      await this.setTokens(data.token, data.refreshToken);
      await apiService.setAuthToken(data.token, data.refreshToken);

      return true;
    } catch (error) {
      console.error('Token refresh error:', error);
      return false;
    }
  }

  /**
   * Update current user
   */
  async updateCurrentUser(updates: Partial<any>): Promise<void> {
    if (!this.currentUser) {
      throw new Error('No user logged in');
    }

    this.currentUser = { ...this.currentUser, ...updates };
    await cacheService.saveUser(this.currentUser);
  }

  /**
   * Get user role
   */
  getUserRole(): string | null {
    return this.currentUser?.role || null;
  }

  /**
   * Check if user is rider
   */
  isRider(): boolean {
    return this.currentUser?.role === 'rider' || this.currentUser?.role === 'user';
  }

  /**
   * Check if user is driver
   */
  isDriver(): boolean {
    return this.currentUser?.role === 'driver';
  }

  /**
   * Verify OTP sent to phone
   */
  async verifyOTP(phone: string, otp: string): Promise<boolean> {
    try {
      const response = await apiService.verifyOTP(phone, otp);
      return response.verified || false;
    } catch (error) {
      console.error('OTP verification error:', error);
      return false;
    }
  }

  /**
   * Request password reset via email or phone
   */
  async requestPasswordReset(emailOrPhone: string): Promise<boolean> {
    try {
      const response = await apiService.resetPassword(emailOrPhone);
      return !!response.message;
    } catch (error) {
      console.error('Password reset request error:', error);
      return false;
    }
  }
}

export const authService = new AuthService();
