export async function start(): Promise<void> {
  const { startServer } = await import('../server.ts');
  await startServer();
}

if (import.meta.main) {
  start().catch((error) => {
    console.error('Failed to start server:', error);
    process.exit(1);
  });
}
