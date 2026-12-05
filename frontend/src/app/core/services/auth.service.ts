import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { AuthResponse, UserSummary, WorkspaceSummary } from '../models/api.models';

interface StoredSession {
  accessToken: string;
  refreshToken: string;
  user: UserSummary;
  workspace: WorkspaceSummary;
}

const STORAGE_KEY = 'uptimepulse_session_v1';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  private readonly sessionSignal = signal<StoredSession | null>(this.loadStoredSession());

  readonly session = this.sessionSignal.asReadonly();
  readonly isAuthenticated = computed(() => !!this.sessionSignal()?.accessToken);
  readonly user = computed(() => this.sessionSignal()?.user ?? null);
  readonly workspace = computed(() => this.sessionSignal()?.workspace ?? null);
  readonly accessToken = computed(() => this.sessionSignal()?.accessToken ?? null);

  login(email: string, password: string): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>('/api/v1/auth/login', { email, password })
      .pipe(tap((res) => this.persistSession(res)));
  }

  register(payload: {
    workspaceName: string;
    workspaceSlug?: string;
    fullName: string;
    email: string;
    password: string;
  }): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>('/api/v1/auth/register', payload)
      .pipe(tap((res) => this.persistSession(res)));
  }

  refresh(): Observable<AuthResponse> {
    const refreshToken = this.sessionSignal()?.refreshToken;
    return this.http
      .post<AuthResponse>('/api/v1/auth/refresh', { refreshToken })
      .pipe(tap((res) => this.persistSession(res)));
  }

  updateWorkspaceSummary(ws: WorkspaceSummary): void {
    const current = this.sessionSignal();
    if (!current) return;
    const next: StoredSession = { ...current, workspace: ws };
    this.sessionSignal.set(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }

  logout(): void {
    this.sessionSignal.set(null);
    localStorage.removeItem(STORAGE_KEY);
    this.router.navigateByUrl('/login');
  }

  private persistSession(res: AuthResponse): void {
    const session: StoredSession = {
      accessToken: res.accessToken,
      refreshToken: res.refreshToken,
      user: res.user,
      workspace: res.workspace,
    };
    this.sessionSignal.set(session);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  }

  private loadStoredSession(): StoredSession | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as StoredSession;
    } catch {
      return null;
    }
  }
}
