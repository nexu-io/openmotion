import { beginWorkBuddySignIn, saveWorkBuddyCredentials, workBuddyAuthFile } from '../src/services/local-agent/workbuddy-auth.ts';

try {
  const flow = await beginWorkBuddySignIn();
  console.log(`Open this page and sign in to authorize WorkBuddy for OpenMotion:\n\n${flow.url}\n\nWaiting for authorization…`);
  const credentials = await flow.complete();
  await saveWorkBuddyCredentials(workBuddyAuthFile(), credentials);
  console.log('WorkBuddy connected. Select WorkBuddy in Studio and start a conversation.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'WorkBuddy sign-in failed.');
  process.exitCode = 1;
}
