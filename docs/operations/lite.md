# Lite desktop frontend

Keep the desktop, server and web checkout on compatible releases. Use the stable
tag matching About T3 Code. Leave the bundled frontend available for recovery.

## Use Lite

- Use the chevron beside a parent to show or hide its children. Opening a
  child reveals its branch. The sidebar keeps separately grouped, pinned,
  snoozed and settled independent threads in their original sections. Search
  still includes independent threads nested in the normal list.
- Toggle **Activity** beside Search to see pending requests and failures first,
  then working threads and unread results across groups in the current scope.
  Select it again to return to the grouped list.
- Choose **Focus** in the chat header to collapse the sidebar, the thread details
  and the right panels. Their toggles still open them, and the sidebar and details
  toggles count failures and items that need attention. Choose **Focus** again
  to restore the earlier layout, also after a restart. While focused, note an
  optional **Next step** for each thread, or use **Continue last** to return to the
  previous one. Drafts are kept. The reading position is kept until the app restarts.
- Long questions scroll in the question area above the answer field. Use the
  header to collapse the options when you need more room to type.
- Fork, delegation and subagent metadata take priority. For independent launches,
  open the parent first so its launch results are loaded. The frontend retains up
  to 512 parent/child ID pairs in local storage on this device. Missing results,
  unloaded sessions and archived threads can leave gaps.
- On the main thread, enable the scripts section of the details panel. When
  T3 supports side chats, choose a preset with the chevron. Click its name to
  send it in a side chat with the current permission mode.
- Choose **Configure bots** from that menu to set each bot's model. **Follow chat**
  uses the composer selection. Reset a fixed model with the reset arrow. For
  CrossReview this chooses the coordinator. Click an avatar to choose a picture.
  Models and cropped avatars are saved locally per environment.
- Alternatively type `@bot` in the composer. Choosing a preset inserts an
  editable prompt and selects its configured model in the current conversation.
  Review the model and prompt before sending.
- **QuickReview** checks changes directly. **TestReview** focuses on coverage.
  **CrossReview** asks the selected model to delegate to three distinct models
  and reconcile findings. This can incur multiple model calls. Availability and
  enforcement depend on the provider and runtime. Read-only behavior is requested
  in the prompt. The frontend grants no new permissions and enforces no sandbox.

## Update and recover

1. Keep local changes safe. Inspect `git status --short` and save the Lite changes
   before starting. Do not rebase a dirty checkout.
2. For an official release tag such as `v0.1.17`, fetch that tag from
   `upstream` (pingdotgg/t3code). On a separate local upgrade branch, rebase
   the saved changes onto the matching tag. Resolve only the integration points.
   Abort the rebase if the desktop bridge or thread schema needs more work.
3. Run `vp i --frozen-lockfile`, check the changed files with `vp run check`,
   run the focused tests and build with `(cd apps/web && vp build)`.
   Test a fork, an unrelated group, a review and a disconnected provider.
4. Keep the previous build. Copy the complete output to a **new** versioned
   directory. Switch via View → Use Custom Frontend only after verifying the
   installed release. Do not build directly into a selected frontend folder.
   To recover, choose **View → Restore Bundled Frontend**. Do not downgrade the live database.

See [Custom frontends](../user/custom-frontends.md) for desktop trust and compatibility.
