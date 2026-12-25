// Compatibility entry point. IAM owns the service and the database.
export * from '../../iam/config-center/server.mjs';
if (import.meta.main) {
  const { startCenter } = await import('../../iam/config-center/server.mjs');
  await startCenter();
}
