import request from 'supertest';
import express from 'express';
import { errorHandler } from '../../middleware/errorHandler.middleware';
import nodemailer from 'nodemailer';

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));
import User from '../../models/User.model';
import Church from '../../models/Church.model';
import { login, register } from './auth.controller';
import { authenticate } from '../../middleware/auth.middleware';

// Extender Request para incluir user
declare global {
  namespace Express {
    interface Request {
      user?: any;
      userId?: string;
      churchId?: string;
      userRole?: string;
    }
  }
}

describe('Auth Module', () => {
  let app: express.Application;
  let testChurchId: string;

  beforeEach(async () => {
    jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: jest.fn().mockResolvedValue({}) } as any);
    process.env.EMAIL_PROVIDER = 'smtp';
    process.env.EMAIL_FROM = 'church-fixture@example.test';
    app = express();
    app.use(express.json());
    
    // Rutas de prueba
    app.post('/auth/register', register);
    app.post('/auth/login', login);
    app.get('/test/protected', authenticate, (_req, res) => res.json({ success: true }));
    app.use(errorHandler);
    
    // Crear iglesia de prueba
    const testChurch = await Church.create({
      name: 'Test Church',
      address: { city: 'Test City', country: 'Test Country' },
      settings: { timezone: 'America/New_York' }
    });
    testChurchId = testChurch._id.toString();
  });

  afterEach(async () => {
    await User.deleteMany({});
  });

  describe('POST /auth/register', () => {
    it('debe registrar un nuevo usuario con credenciales válidas', async () => {
      const response = await request(app)
        .post('/auth/register')
        .send({
          email: 'test@test.com',
          password: 'Test1234!',
          name: 'Test User',
          churchId: testChurchId
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.emailSent).toBe(true);
      expect(await User.findOne({ email: 'test@test.com' })).toMatchObject({ role: 'VIEWER', isActive: false });
    });

    it('debe rechazar registro con email inválido', async () => {
      const response = await request(app)
        .post('/auth/register')
        .send({
          email: 'invalid-email',
          password: 'Test1234!',
          name: 'Test User',
          churchId: testChurchId
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });

    it('debe rechazar contraseña débil', async () => {
      const response = await request(app)
        .post('/auth/register')
        .send({
          email: 'test@test.com',
          password: '123',
          name: 'Test User',
          churchId: testChurchId
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.message).toContain('contraseña');
    });

    it('debe evitar registro duplicado de email', async () => {
      // Primer registro
      await request(app)
        .post('/auth/register')
        .send({
          email: 'test@test.com',
          password: 'Test1234!',
          name: 'Test User',
          churchId: testChurchId
        });

      // Verificar usuario en DB
      const user = await User.findOne({ email: 'test@test.com' });
      if (user) {
        user.isEmailVerified = true;
        await user.save();
      }

      // Intento de registro duplicado
      const response = await request(app)
        .post('/auth/register')
        .send({
          email: 'test@test.com',
          password: 'Test1234!',
          name: 'Test User 2',
          churchId: testChurchId
        });

      expect(response.status).toBe(400);
      expect(response.body.message).toContain('ya existe');
    });

    it('el registro público no concede privilegios aunque solicite SUPER_ADMIN', async () => {
      const response = await request(app)
        .post('/auth/register')
        .send({
          email: 'unprivileged@test.com',
          password: 'Test1234!',
          name: 'Test User',
          role: 'SUPER_ADMIN',
          churchId: testChurchId
        });

      expect(response.status).toBe(201);
      expect(await User.findOne({ email: 'unprivileged@test.com' })).toMatchObject({ role: 'VIEWER', isActive: false });
    });
  });

  describe('POST /auth/login', () => {
    beforeEach(async () => {
      // Crear usuario de prueba verificado
      const user = await User.create({
        email: 'testlogin@test.com',
        passwordHash: 'Test1234!',
        fullName: 'Login Test',
        role: 'VIEWER',
        churchId: testChurchId,
        isEmailVerified: true,
        isActive: true
      });
      await user.save();
    });

    it('debe hacer login con credenciales válidas', async () => {
      const response = await request(app)
        .post('/auth/login')
        .send({
          email: 'testlogin@test.com',
          password: 'Test1234!'
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveProperty('accessToken');
      expect(response.body.data.user).toHaveProperty('email', 'testlogin@test.com');
    });

    it('debe rechazar contraseña incorrecta', async () => {
      const response = await request(app)
        .post('/auth/login')
        .send({
          email: 'testlogin@test.com',
          password: 'WrongPassword123!'
        });

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.message).toBeTruthy();
    });

    it('debe rechazar login de usuario inexistente', async () => {
      const response = await request(app)
        .post('/auth/login')
        .send({
          email: 'noexiste@test.com',
          password: 'Test1234!'
        });

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
    });

    it('debe bloquear cuenta después de 5 intentos fallidos', async () => {
      // 5 intentos fallidos
      for (let i = 0; i < 5; i++) {
        await request(app)
          .post('/auth/login')
          .send({
            email: 'testlogin@test.com',
            password: 'WrongPassword!'
          });
      }

      // 6to intento debe estar bloqueado
      const response = await request(app)
        .post('/auth/login')
        .send({
          email: 'testlogin@test.com',
          password: 'Test1234!'
        });

      expect(response.status).toBe(429);
      expect(response.body.blockedUntil).toBeTruthy();
    });

    it('debe normalizar email (case-insensitive)', async () => {
      const response = await request(app)
        .post('/auth/login')
        .send({
          email: 'TESTLOGIN@TEST.COM',
          password: 'Test1234!'
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
    });
  });

  describe('JWT Token Validation', () => {
    it('debe validar token JWT válido', async () => {
      // Crear usuario
      const user = await User.create({
        email: 'jwttest@test.com',
        passwordHash: 'Test1234!',
        fullName: 'JWT Test',
        role: 'VIEWER',
        churchId: testChurchId,
        isEmailVerified: true,
        isActive: true
      });

      // Hacer login para obtener token
      const loginResponse = await request(app)
        .post('/auth/login')
        .send({
          email: 'jwttest@test.com',
          password: 'Test1234!'
        });

      const token = loginResponse.body.data.accessToken;

      // Crear ruta protegida para prueba

      // Hacer request con token
      const response = await request(app)
        .get('/test/protected')
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      user.passwordHash = 'ReplacementFixture123!';
      await user.save();
      const revoked = await request(app).get('/test/protected').set('Authorization', `Bearer ${token}`);
      expect(revoked.status).toBe(401);
    });

    it('debe rechazar request sin token', async () => {

      const response = await request(app)
        .get('/test/protected');

      expect(response.status).toBe(401);
    });

    it('debe rechazar token inválido', async () => {

      const response = await request(app)
        .get('/test/protected')
        .set('Authorization', 'Bearer invalid-token-12345');

      expect(response.status).toBe(401);
    });
  });
});
