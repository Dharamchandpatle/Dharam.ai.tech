import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { ACTOR_MODELS } from '@jobsetu/shared';

/** Append-only record of privileged actions. Updates and deletes are blocked at the model layer. */
const auditLogSchema = new Schema(
  {
    actor: {
      type: new Schema(
        {
          kind: { type: String, enum: ACTOR_MODELS, required: true },
          id: { type: Schema.Types.ObjectId, default: null },
          email: { type: String, default: null },
          role: { type: String, default: null },
        },
        { _id: false },
      ),
      required: true,
    },
    /** Dotted verb, e.g. `job.publish`, `employer.verify`, `setting.update`. */
    action: { type: String, required: true, trim: true, maxlength: 80, match: /^[a-z_]+\.[a-z_]+$/ },
    resource: {
      type: new Schema(
        {
          type: { type: String, required: true },
          id: { type: Schema.Types.ObjectId, default: null },
        },
        { _id: false },
      ),
      required: true,
    },
    changes: {
      type: new Schema(
        { before: Schema.Types.Mixed, after: Schema.Types.Mixed },
        { _id: false },
      ),
      default: null,
    },
    metadata: { type: Schema.Types.Mixed, default: null },
    result: { type: String, enum: ['success', 'failure'], default: 'success' },
    reason: { type: String, maxlength: 200, default: null },
    ip: { type: String, default: null },
    userAgent: { type: String, maxlength: 500, default: null },
    requestId: { type: String, default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

const blockMutation = () => {
  throw new Error('AuditLog entries are immutable');
};
auditLogSchema.pre(
  ['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne'],
  blockMutation,
);
auditLogSchema.pre(['deleteOne', 'deleteMany', 'findOneAndDelete'], blockMutation);
auditLogSchema.pre('save', function () {
  if (!this.isNew) blockMutation();
});

auditLogSchema.index({ 'resource.type': 1, 'resource.id': 1, createdAt: -1 });
auditLogSchema.index({ 'actor.kind': 1, 'actor.id': 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ result: 1, createdAt: -1 });
auditLogSchema.index({ createdAt: -1 });

export type IAuditLog = InferSchemaType<typeof auditLogSchema>;
export type AuditLogDocument = HydratedDocument<IAuditLog>;
export const AuditLog = model<IAuditLog>('AuditLog', auditLogSchema);
