const { createHash, timingSafeEqual } = require('node:crypto');
const { DomainError, email, object } = require('./validation');

const sessionCookie = 'magea_session';
const sessionDuration = 12 * 60 * 60 * 1000;
const attemptWindow = 15 * 60 * 1000;
const maxAttempts = 10;
const digest = (value) => createHash('sha256').update(value).digest();

class Auth {
  constructor(store) {
    this.store = store;
    this.adminEmail = email(process.env.MAGEA_ADMIN_EMAIL, true);
    const password = process.env.MAGEA_ADMIN_PASSWORD;
    if (typeof password !== 'string' || password.length < 12 || password.length > 256) {
      throw new Error('Defina MAGEA_ADMIN_PASSWORD com 12 a 256 caracteres.');
    }
    this.passwordDigest = digest(password);
    this.cookieOptions = {
      httpOnly: true,
      sameSite: 'strict',
      path: '/api',
      secure: process.env.MAGEA_SECURE_COOKIE === 'true' ||
        (process.env.NODE_ENV === 'production' && process.env.MAGEA_SECURE_COOKIE !== 'false'),
    };
    this.failures = 0;
    this.firstFailureAt = 0;
  }

  login(input, request, response) {
    if (Date.now() - this.firstFailureAt > attemptWindow) {
      this.failures = 0;
      this.firstFailureAt = Date.now();
    }
    if (this.failures >= maxAttempts) {
      throw new DomainError('Muitas tentativas de acesso. Aguarde 15 minutos.', 429);
    }
    const body = object(input);
    const normalizedEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' && body.password.length <= 256 ? body.password : '';
    const passwordMatches = timingSafeEqual(this.passwordDigest, digest(password));
    if (!passwordMatches || normalizedEmail !== this.adminEmail) {
      this.failures += 1;
      throw new DomainError('E-mail ou senha inválidos.', 401);
    }
    this.failures = 0;

    this.store.revokeSession(this.tokenFrom(request));
    const token = this.store.issueSession(sessionDuration);
    response.cookie(sessionCookie, token, { ...this.cookieOptions, maxAge: sessionDuration });
    return { email: this.adminEmail };
  }

  logout(request, response) {
    this.store.revokeSession(this.tokenFrom(request));
    response.clearCookie(sessionCookie, this.cookieOptions);
    return { success: true };
  }

  tokenFrom(request) {
    const cookies = request.headers.cookie ?? '';
    return /(?:^|;\s*)magea_session=([A-Za-z0-9_-]{43})(?:;|$)/u.exec(cookies)?.[1];
  }

  authenticate(request) {
    if (!this.store.sessionIsActive(this.tokenFrom(request))) {
      throw new DomainError('Entre para acessar o MAGEA.', 401);
    }
  }
}

module.exports = { Auth };
