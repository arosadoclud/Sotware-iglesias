import mongoose, { Schema, Document, Model } from 'mongoose';
import bcrypt from 'bcryptjs';
import { Permission, DEFAULT_ROLE_PERMISSIONS } from '../config/permissions';

// Enum para roles — expandido de 3 a 6 roles (Paso 2: RBAC)
// Jerarquía: SUPER_ADMIN > PASTOR > ADMIN > MINISTRY_LEADER > EDITOR > VIEWER
export enum UserRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  PASTOR = 'PASTOR',
  ADMIN = 'ADMIN',
  MINISTRY_LEADER = 'MINISTRY_LEADER',
  EDITOR = 'EDITOR',
  VIEWER = 'VIEWER',
}

// Interface para el documento
export interface IUser extends Document {
  _id: mongoose.Types.ObjectId;
  churchId: mongoose.Types.ObjectId;
  email: string;
  passwordHash: string;
  fullName: string;
  avatarUrl?: string;
  sessionVersion?: number;
  role: UserRole;
  permissions: string[];           // Permisos personalizados
  useCustomPermissions: boolean;   // Si true, usa permissions; si false, usa los del rol
  isSuperUser: boolean;            // Super usuario con todos los permisos (solo uno por iglesia)
  isActive: boolean;
  failedLoginAttempts: number;     // Intentos de login fallidos
  lockUntil?: Date;                // Fecha hasta la cual la cuenta está bloqueada
  passwordResetToken?: string;     // Token para recuperar contraseña
  passwordResetExpires?: Date;     // Expiración del token de recuperación
  isEmailVerified: boolean;        // Si el email ha sido verificado
  emailVerificationToken?: string; // Token para verificación de email
  emailVerificationExpires?: Date; // Expiración del token de verificación
  lastLogin?: Date;
  refreshToken?: string;
  createdBy?: mongoose.Types.ObjectId; // Usuario que lo creó
  callMeBotPhone?: string;           // Número de teléfono para notificaciones WhatsApp
  callMeBotApiKey?: string;          // API key de CallMeBot
  notifyBirthdays?: boolean;         // Si quiere recibir alertas de cumpleaños
  additionalRecipients?: Array<{    // Otros admins que también recibirán la notificación
    name: string;
    phone: string;
    apiKey: string;
  }>;
  createdAt: Date;
  updatedAt: Date;
  
  // Métodos
  comparePassword(candidatePassword: string): Promise<boolean>;
  getPublicProfile(): object;
  getEffectivePermissions(): string[];
}

// Schema
const UserSchema = new Schema<IUser>(
  {
    churchId: {
      type: Schema.Types.ObjectId,
      ref: 'Church',
      required: [true, 'El ID de la iglesia es requerido'],
      index: true,
    },
    email: {
      type: String,
      required: [true, 'El email es requerido'],
      unique: true,
      trim: true,
      lowercase: true,
      match: [
        /^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/,
        'Por favor ingrese un email válido',
      ],
    },
    passwordHash: {
      type: String,
      required: [true, 'La contraseña es requerida'],
      minlength: [6, 'La contraseña debe tener al menos 6 caracteres'],
      select: false, // No incluir en queries por defecto
    },
    fullName: {
      type: String,
      required: [true, 'El nombre completo es requerido'],
      trim: true,
      maxlength: [255, 'El nombre no puede exceder 255 caracteres'],
    },
    avatarUrl: { type: String, default: '' },
    sessionVersion: { type: Number, default: 0 },
    role: {
      type: String,
      enum: Object.values(UserRole),
      default: UserRole.VIEWER,
      required: true,
    },
    permissions: {
      type: [String],
      default: [],
    },
    useCustomPermissions: {
      type: Boolean,
      default: false,
    },
    isSuperUser: {
      type: Boolean,
      default: false,
      index: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
    },
    lockUntil: {
      type: Date,
    },
    passwordResetToken: {
      type: String,
      select: false,
    },
    passwordResetExpires: {
      type: Date,
      select: false,
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerificationToken: {
      type: String,
      select: false,
    },
    emailVerificationExpires: {
      type: Date,
      select: false,
    },
    lastLogin: {
      type: Date,
    },
    refreshToken: {
      type: String,
      select: false,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    callMeBotPhone:  { type: String, trim: true },
    callMeBotApiKey: { type: String, trim: true, select: false },
    notifyBirthdays: { type: Boolean, default: true },
    additionalRecipients: {
      type: [{
        name:   { type: String, trim: true, default: '' },
        phone:  { type: String, trim: true, default: '' },
        apiKey: { type: String, trim: true, select: false },
      }],
      default: [],
      select: false,
    },
  },
  {
    timestamps: true,
    collection: 'users',
  }
);

// Índices (email ya tiene unique: true en la definición del campo)
UserSchema.index({ churchId: 1, role: 1 });
UserSchema.index({ churchId: 1, isActive: 1 });

// Hash de contraseña antes de guardar
UserSchema.pre('save', async function (next) {
  // Solo hashear si la contraseña fue modificada
  if (!this.isModified('passwordHash')) {
    return next();
  }

  try {
    const salt = await bcrypt.genSalt(10);
    this.passwordHash = await bcrypt.hash(this.passwordHash, salt);
    if (!this.isNew) {
      this.sessionVersion = (this.sessionVersion ?? 0) + 1;
    }
    next();
  } catch (error: any) {
    next(error);
  }
});

// Método para comparar contraseñas
UserSchema.methods.comparePassword = async function (
  candidatePassword: string
): Promise<boolean> {
  try {
    return await bcrypt.compare(candidatePassword, this.passwordHash);
  } catch (error) {
    throw new Error('Error al comparar contraseñas');
  }
};

// Método para obtener perfil público (sin datos sensibles)
UserSchema.methods.getPublicProfile = function () {
  return {
    id: this._id,
    email: this.email,
    fullName: this.fullName,
    role: this.role,
    churchId: this.churchId,
    isSuperUser: this.isSuperUser,
    isActive: this.isActive,
    isLocked: this.lockUntil ? new Date() < this.lockUntil : false,
    lockUntil: this.lockUntil,
    failedLoginAttempts: this.failedLoginAttempts || 0,
    lastLogin: this.lastLogin,
    permissions: this.getEffectivePermissions(),
    useCustomPermissions: this.useCustomPermissions,
    callMeBotPhone: this.callMeBotPhone,
    notifyBirthdays: this.notifyBirthdays,
    createdAt: this.createdAt,
  };
};

// Método para obtener los permisos efectivos del usuario
// Cuando useCustomPermissions=true, 'permissions' es la lista COMPLETA (reemplazo total).
// El superusuario puede incluso dejar el array vacío para bloquear todo acceso.
UserSchema.methods.getEffectivePermissions = function (): string[] {
  // Si es super usuario, tiene todos los permisos
  if (this.isSuperUser) {
    return Object.values(Permission);
  }
  // Si tiene control total activado, usar exactamente la lista almacenada
  // (puede ser vacía si el superusuario quitó todos los permisos)
  if (this.useCustomPermissions) {
    return this.permissions ? [...this.permissions] : [];
  }
  // Si no, retornar los permisos por defecto del rol
  const rolePermissions: string[] = DEFAULT_ROLE_PERMISSIONS[this.role] || [];
  return rolePermissions;
};

// Método estático para buscar por email
UserSchema.statics.findByEmail = function (email: string) {
  return this.findOne({ email: email.toLowerCase() });
};

// Exportar modelo
const User: Model<IUser> = mongoose.model<IUser>('User', UserSchema);
export default User;
