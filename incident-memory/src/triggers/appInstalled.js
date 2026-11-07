import { enqueueJobs } from '../queue/jobs';

// Runs on avi:forge:installed:app. Builds memory from past resolved incidents
// so a fresh install can match from day one. Delayed because app permissions
// can take a moment to propagate after install.
export const onAppInstalled = async () => {
  await enqueueJobs([{ type: 'scan', trigger: 'install', delayInSeconds: 60 }]);
  console.log('queued backfill scan after install');
};
