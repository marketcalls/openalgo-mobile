// android:gwpAsanMode="never" on the generated AndroidManifest.xml's <application>.
//
// Android 14 and later run a sample of every app's launches (about 1%) with Recoverable GWP-ASan
// when the manifest leaves gwpAsanMode unset. GWP-ASan records a stack trace at each sampled
// free with bionic's android_unsafe_frame_pointer_chase, bounded by the thread's own stack; Hermes
// runs JS on stacks of its own (hoost_make_fcontext), so that walk can leave the stack and fault.
// CI run 46091731232 lost two app launches to it on the main thread within 2 s of start (SIGSEGV
// SEGV_ACCERR in android_unsafe_frame_pointer_chase ← gwp_asan::GuardedPoolAllocator::deallocate
// ← libhermesvm.so ← hoost_make_fcontext), each failing its flow at the first tap. "never" turns
// off only this sampling allocator: the app's own memory and Hermes are unchanged.

const MODE = 'android:gwpAsanMode'

function applyGwpAsanNever(manifest) {
  const app = manifest?.manifest?.application?.[0]
  if (!app) throw new Error('AndroidManifest.xml has no <application>')
  app.$ = { ...app.$, [MODE]: 'never' }
  return manifest
}

module.exports = { applyGwpAsanNever, MODE }
