/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 * Copyright (c) 2026 Luca Mari
 */

(function initRuntimeController(global) {
  function createRuntimeController(options = {}) {
    const {
      session,
      getExecution,
      timedState,
      t,
      enforceStrictDefinitions,
      ensureBreakpointReady,
      prepareForExecution,
      isExecutionEnded,
      refreshRuntimeView,
      render,
      updateEditingLockUi,
      setStatusKey,
      setStatus,
      formatNumberValue,
      formatExecutionDuration,
      evalReasonText,
      localizeExpressionErrorMessage = (message) => message,
      evaluateBreakpointConditionAtTime,
      openWatchDebugger,
      openSemanticBreakpointMessage,
      clearVisualHistory,
      clearSimulationHistory,
      onTimedExecutionStarted = null,
      onTimedExecutionStopped = null,
      onFullExecutionStarted = null,
      onFullExecutionStopped = null,
      yieldToUi = null,
      onExecutionProgress = null,
      yieldForProgress = null,
      hasStrictExecutionBlock = () => false,
      buildEvaluationEnv = null,
      setIntervalFn = global.setInterval?.bind(global),
      clearIntervalFn = global.clearInterval?.bind(global),
      nowFn = () => Date.now(),
      monotonicNowFn = () => (global.performance?.now ? global.performance.now() : Date.now()),
    } = options;

    if (!session || typeof getExecution !== "function" || !timedState || !t) {
      throw new Error("STGraphXRuntimeController requires session, execution access, timedState, and translation dependencies");
    }

    function validateTimeConfig() {
      const execution = getExecution();
      const t0 = Number(execution?.t0);
      const dt = Number(execution?.dt);
      const t1 = Number(execution?.t1);
      if (!Number.isFinite(t0) || !Number.isFinite(dt) || !Number.isFinite(t1)) {
        setStatusKey?.("error.timeInvalid");
        return null;
      }
      if (dt === 0) {
        setStatusKey?.("error.timeStepZero");
        return null;
      }
      if ((dt > 0 && t0 > t1) || (dt < 0 && t0 < t1)) {
        setStatusKey?.("error.timeDirection");
        return null;
      }
      return { t0, dt, t1 };
    }

    function validatePlayConfig() {
      const dt = Number(getExecution()?.dt);
      if (!Number.isFinite(dt)) {
        setStatusKey?.("error.timeInvalid");
        return null;
      }
      if (dt === 0) {
        setStatusKey?.("error.timeStepZero");
        return null;
      }
      return { dt };
    }

    function clearTimedExecutionStateSilently() {
      if (timedState.timedRunHandle != null) {
        clearIntervalFn?.(timedState.timedRunHandle);
      }
      timedState.timedRunHandle = null;
      timedState.timedStepRunning = false;
      timedState.timedRunStartedAt = 0;
      timedState.timedStepLastActivityAt = 0;
      timedState.timedRunMode = null;
    }

    function stopTimedExecution(updateStatus = true, reason = "stopped") {
      const hadHandle = timedState.timedRunHandle != null;
      const wasRunningStep = timedState.timedStepRunning === true;
      const mode = timedState.timedRunMode;
      clearTimedExecutionStateSilently();
      if (hadHandle || wasRunningStep) {
        updateEditingLockUi?.();
        if (updateStatus) {
          setStatusKey?.(mode === "play" ? "status.playStopped" : "status.timedStopped");
        }
        render?.();
        onTimedExecutionStopped?.({ reason });
      }
    }

    function evaluationEnv() {
      return typeof buildEvaluationEnv === "function"
        ? buildEvaluationEnv()
        : { rootExecution: getExecution(), stack: [] };
    }

    function hasReachedExecutionEnd(timeValue, cfg) {
      const epsilon = Math.max(1e-12, Math.abs(cfg.dt) * 1e-9);
      if (cfg.dt > 0) {
        return timeValue >= cfg.t1 - epsilon;
      }
      return timeValue <= cfg.t1 + epsilon;
    }

    function reportExecutionProgress(timeValue, cfg) {
      const total = Math.abs(Number(cfg?.t1) - Number(cfg?.t0));
      const elapsed = Math.abs(Number(timeValue) - Number(cfg?.t0));
      const fraction = Number.isFinite(total) && total > Number.EPSILON && Number.isFinite(elapsed)
        ? Math.max(0, Math.min(1, elapsed / total))
        : 0;
      onExecutionProgress?.({ time: timeValue, fraction });
    }

    function visualRefreshInterval(execution) {
      const value = Number(execution?.renderEverySteps);
      return Number.isFinite(value) && value >= 1 ? Math.round(value) : 1;
    }

    function stopOnEvaluationError(execution) {
      return Boolean(execution?.stopOnRuntimeError);
    }

    function refreshAfterStep(force = false) {
      refreshRuntimeView?.({ force });
      return true;
    }

    function presentBreakpointHit(result, timeValue) {
      setStatusKey?.("status.breakpointHit", {
        time: formatNumberValue?.(Number(timeValue)),
      });
      const message = String(result?.message ?? "").trim();
      if (message) {
        openSemanticBreakpointMessage?.(message);
      } else {
        openWatchDebugger?.();
      }
    }

    async function ensureExecutionReady({ playMode = false } = {}) {
      if (!enforceStrictDefinitions?.()) {
        return null;
      }
      if (!ensureBreakpointReady?.()) {
        return null;
      }
      if (!(await prepareForExecution?.())) {
        return null;
      }
      return playMode ? validatePlayConfig() : validateTimeConfig();
    }

    async function executeOneStep(restartIfEnded = true, {
      refreshView = true,
      notifyBreakpoint = true,
      reportProgress = true,
      playMode = false,
    } = {}) {
      const execution = getExecution();
      const cfg = await ensureExecutionReady({ playMode });
      if (!cfg) {
        return false;
      }

      let restarted = false;
      const hasStateSnapshot = session.hasInitializedStateSnapshot();
      if (!playMode && isExecutionEnded(cfg)) {
        if (!restartIfEnded) {
          setStatusKey?.("status.evalDone", {
            count: 0,
            time: formatNumberValue?.(Number(execution.currentTime ?? cfg.t0)),
          });
          return { ok: false, breakpointHit: false, completed: true };
        }
        execution.currentTime = null;
        restarted = true;
      }
      if (execution.currentTime != null && !hasStateSnapshot) {
        execution.currentTime = null;
        restarted = true;
      }
      const nextTime = execution.currentTime == null ? (playMode ? 0 : cfg.t0) : execution.currentTime + cfg.dt;

      const startingFresh = execution.currentTime == null;
      if (restarted) {
        clearVisualHistory?.();
        clearSimulationHistory?.();
      } else if (startingFresh) {
        clearSimulationHistory?.();
      }

      if (execution.currentTime == null) {
        session.clearSubmodelState();
        session.initializeAt(nextTime, undefined, undefined, { playMode });
      } else {
        session.promotePending();
      }

      const stepResult = session.evaluateAtTime(nextTime, {
        ...evaluationEnv(),
        playMode,
      }, { playMode });
      execution.currentTime = nextTime;
      if (reportProgress && !playMode) {
        reportExecutionProgress(nextTime, cfg);
      }
      const breakpointResult = evaluateBreakpointConditionAtTime?.(nextTime) || { hit: false, invalid: false };

      if (breakpointResult.invalid) {
        if (refreshView) {
          refreshAfterStep(true);
        }
        setStatus?.(
          t("error.breakpointInvalid", {
            reason: breakpointResult.message || t("error.evalReason.runtime"),
          }),
          true,
        );
        openWatchDebugger?.();
        return { ok: false, breakpointHit: false };
      }

      if (breakpointResult.hit) {
        if (refreshView) {
          refreshAfterStep(true);
        }
        if (notifyBreakpoint) {
          presentBreakpointHit(breakpointResult, nextTime);
        }
        return {
          ok: true,
          breakpointHit: true,
          breakpointMessage: String(breakpointResult.message ?? "").trim(),
          completed: false,
        };
      }

      const completed = !playMode && hasReachedExecutionEnd(nextTime, cfg);

      if (restarted && stepResult.errorCount === 0) {
        setStatusKey?.("status.executionRestarted", {
          time: formatNumberValue?.(Number(nextTime)),
          count: stepResult.successCount,
        });
      } else if (stepResult.errorCount > 0) {
        setStatusKey?.(playMode ? "error.evalPlayFailed" : "error.evalStepFailed", {
          node: stepResult.firstErrorNode,
          reason: stepResult.firstErrorMessage ? localizeExpressionErrorMessage(stepResult.firstErrorMessage) : evalReasonText?.(stepResult.firstErrorReason),
          time: formatNumberValue?.(Number(nextTime)),
        });
      } else if (stepResult.rangeViolation) {
        setStatusKey?.("warning.rangeViolation", stepResult.rangeViolation);
      } else if (completed) {
        setStatusKey?.("status.evalDone", {
          count: stepResult.successCount,
          time: formatNumberValue?.(Number(nextTime)),
        });
      }
      if (refreshView) {
        refreshAfterStep(stepResult.errorCount > 0 || completed);
      }
      return {
        ok: stepResult.errorCount === 0 || !stopOnEvaluationError(execution),
        breakpointHit: false,
        completed,
        runtimeError: stepResult.errorCount > 0,
      };
    }

    let activeFullRun = null;

    async function executeAll() {
      if (activeFullRun) return;
      const execution = getExecution();
      if (!enforceStrictDefinitions?.()) {
        return;
      }
      if (!ensureBreakpointReady?.()) {
        return;
      }
      if (!(await prepareForExecution?.())) {
        return;
      }
      stopTimedExecution(false);
      const cfg = validateTimeConfig();
      if (!cfg) {
        return;
      }

      let finishFullRun;
      const run = { cancelled: false, finished: new Promise((resolve) => { finishFullRun = resolve; }) };
      activeFullRun = run;
      onFullExecutionStarted?.();
      reportExecutionProgress(cfg.t0, cfg);
      try {
        // Give the host a frame to present the active state before the
        // synchronous calculation loop occupies the JavaScript thread.
        await yieldToUi?.();
        if (run.cancelled) return;

        let continuing = execution.currentTime != null && session.hasInitializedStateSnapshot();
        if (continuing && isExecutionEnded(cfg)) {
          continuing = false;
        }

        if (!continuing) {
          execution.currentTime = null;
          clearVisualHistory?.();
          clearSimulationHistory?.();
          session.clearSubmodelState();
          session.initializeAt(cfg.t0);
          refreshRuntimeView?.();
        }

        const execStartedAt = monotonicNowFn();
        const maxSteps = 100000;
        const epsilon = Math.max(1e-12, Math.abs(cfg.dt) * 1e-9);
        const timeValues = [];
        let current = continuing ? execution.currentTime + cfg.dt : cfg.t0;
        for (let i = 0; i < maxSteps; i += 1) {
          if ((cfg.dt > 0 && current > cfg.t1 + epsilon) || (cfg.dt < 0 && current < cfg.t1 - epsilon)) {
            break;
          }
          timeValues.push(current);
          current += cfg.dt;
        }

        if (timeValues.length === 0) {
          setStatusKey?.("error.timeInvalid");
          return;
        }
        if (timeValues.length >= maxSteps) {
          setStatusKey?.("error.timeTooManySteps", { max: maxSteps });
          return;
        }

        let successCount = 0;
        let totalErrorCount = 0;
        let firstErrorNode = null;
        let firstErrorReason = null;
        let firstErrorMessage = "";
        let firstErrorTime = null;
        let firstRangeViolation = null;
        let lastTime = timeValues[timeValues.length - 1];
        let breakpointHit = false;
        let breakpointHitResult = null;
        let lastProgressUpdateAt = monotonicNowFn();

        for (let idx = 0; idx < timeValues.length; idx += 1) {
          if (run.cancelled) return;
          const timeValue = timeValues[idx];
          if (continuing || idx > 0) {
            session.promotePending();
          }
          const stepResult = session.evaluateAtTime(timeValue, evaluationEnv());
          if (!firstRangeViolation && stepResult.rangeViolation) {
            firstRangeViolation = stepResult.rangeViolation;
          }
          successCount = stepResult.successCount;
          totalErrorCount += stepResult.errorCount;
          if (!firstErrorNode && stepResult.firstErrorNode) {
            firstErrorNode = stepResult.firstErrorNode;
            firstErrorReason = stepResult.firstErrorReason;
            firstErrorMessage = stepResult.firstErrorMessage || "";
            firstErrorTime = timeValue;
          }
          lastTime = timeValue;
          const now = monotonicNowFn();
          if (idx === timeValues.length - 1 || now - lastProgressUpdateAt >= 40) {
            reportExecutionProgress(timeValue, cfg);
            if (typeof yieldForProgress === "function" && idx < timeValues.length - 1) {
              await yieldForProgress();
              if (run.cancelled) return;
            }
            lastProgressUpdateAt = monotonicNowFn();
          }
          if (stepResult.errorCount > 0 && stopOnEvaluationError(execution)) {
            break;
          }
          const stepBreakpointResult = evaluateBreakpointConditionAtTime?.(timeValue) || { hit: false, invalid: false };
          if (stepBreakpointResult.invalid) {
            refreshRuntimeView?.();
            setStatus?.(
              t("error.breakpointInvalid", {
                reason: stepBreakpointResult.message || t("error.evalReason.runtime"),
              }),
              true,
            );
            openWatchDebugger?.();
            return;
          }
          if (stepBreakpointResult.hit) {
            breakpointHit = true;
            breakpointHitResult = stepBreakpointResult;
            break;
          }
        }

        execution.currentTime = lastTime;
        refreshRuntimeView?.();

        if (breakpointHit) {
          presentBreakpointHit(breakpointHitResult, lastTime);
        } else if (firstErrorNode) {
          setStatusKey?.("error.evalFailedDetailedTime", {
            node: firstErrorNode,
            count: totalErrorCount,
            reason: firstErrorMessage ? localizeExpressionErrorMessage(firstErrorMessage) : evalReasonText?.(firstErrorReason),
            time: formatNumberValue?.(Number(firstErrorTime)),
          });
        } else if (firstRangeViolation) {
          setStatusKey?.("warning.rangeViolation", firstRangeViolation);
        } else {
          setStatusKey?.("status.evalDoneTime", {
            count: successCount,
            steps: timeValues.length,
            time: formatNumberValue?.(Number(lastTime)),
            duration: formatExecutionDuration?.(monotonicNowFn() - execStartedAt),
          });
        }
      } finally {
        if (activeFullRun === run) activeFullRun = null;
        onFullExecutionStopped?.();
        finishFullRun();
      }
    }

    async function runManualStep() {
      if (!enforceStrictDefinitions?.()) {
        return;
      }
      stopTimedExecution(false);
      await executeOneStep(true);
    }

    async function resetExecution() {
      if (activeFullRun) {
        const run = activeFullRun;
        run.cancelled = true;
        await run.finished;
      }
      stopTimedExecution(false);
      if (!(await prepareForExecution?.())) {
        return;
      }
      const execution = getExecution();
      const cfg = validateTimeConfig();
      if (!cfg) {
        return;
      }
      execution.currentTime = null;
      clearVisualHistory?.();
      clearSimulationHistory?.();
      session.clearSubmodelState();
      session.initializeAt(cfg.t0);
      // Reset also restores the t0 preview, including outputs fed by submodels.
      session.evaluateAtTime(cfg.t0, evaluationEnv());
      refreshRuntimeView?.();
      setStatusKey?.("status.executionReset", { time: formatNumberValue?.(Number(cfg.t0)) });
    }

    async function startTimedExecution(playMode = false) {
      const execution = getExecution();
      if (timedState.timedRunHandle != null) {
        stopTimedExecution(true, "stopped");
        return;
      }

      const cfg = await ensureExecutionReady({ playMode });
      const delayMs = Number(execution.delayMs);
      if (!cfg) {
        return;
      }
      if (!Number.isFinite(delayMs) || delayMs <= 0) {
        setStatusKey?.("error.timeDelayInvalid");
        return;
      }

      const ended = !playMode && isExecutionEnded(cfg);
      const isFreshStart = execution.currentTime == null || ended || !session.hasInitializedStateSnapshot();
      if (isFreshStart) {
        clearVisualHistory?.();
        if (ended) {
          execution.currentTime = null;
        }
        refreshRuntimeView?.();
      }

      timedState.timedStepRunning = false;
      timedState.timedRunMode = playMode ? "play" : "timed";
      timedState.timedRunStartedAt = nowFn();
      timedState.timedStepLastActivityAt = timedState.timedRunStartedAt;
      updateEditingLockUi?.();

      timedState.timedRunHandle = setIntervalFn(async () => {
        if (timedState.timedStepRunning) {
          return;
        }
        timedState.timedStepRunning = true;
        timedState.timedStepLastActivityAt = nowFn();
        updateEditingLockUi?.();
        try {
          const stepsPerRefresh = visualRefreshInterval(execution);
          let outcome = null;
          timedState.batchingVisualRefresh = true;
          try {
            for (let step = 0; step < stepsPerRefresh; step += 1) {
              outcome = await executeOneStep(false, {
                refreshView: false,
                notifyBreakpoint: false,
                reportProgress: false,
                playMode,
              });
              if (!outcome?.ok || outcome.completed || outcome.breakpointHit) {
                break;
              }
            }
          } finally {
            timedState.batchingVisualRefresh = false;
          }
          // The delay controls the visual cadence. renderEverySteps only batches
          // calculations between two visual updates.
          if (outcome) {
            refreshRuntimeView?.({
              force: !outcome.ok || outcome.completed || outcome.breakpointHit,
            });
            // The browser can paint only between visual batches. Reporting
            // here keeps the progress indicator in sync with that cadence.
            if (!playMode) {
              reportExecutionProgress(execution.currentTime, cfg);
            }
          }
          if (!outcome || !outcome.ok) {
            stopTimedExecution(false, outcome?.completed ? "completed" : "stopped");
            if (!outcome?.completed && !outcome?.runtimeError && !(hasStrictExecutionBlock?.())) {
              setStatusKey?.(playMode ? "status.playStopped" : "status.timedStopped");
            }
          } else if (outcome.completed) {
            stopTimedExecution(false, "completed");
          } else if (outcome.breakpointHit) {
            stopTimedExecution(false, "breakpoint");
            presentBreakpointHit({ message: outcome.breakpointMessage }, execution.currentTime);
          }
        } catch (err) {
          stopTimedExecution(false, "error");
          setStatus?.(err?.message || t("error.evalReason.runtime"), true);
        } finally {
          timedState.timedStepRunning = false;
          timedState.timedStepLastActivityAt = nowFn();
          updateEditingLockUi?.();
        }
      }, delayMs);

      setStatusKey?.(playMode ? "status.playStarted" : "status.timedStarted", { delay: delayMs });
      render?.();
      onTimedExecutionStarted?.({ delay: delayMs, mode: playMode ? "play" : "timed" });
    }

    async function toggleTimedExecution() {
      return startTimedExecution(false);
    }

    async function togglePlayExecution() {
      return startTimedExecution(true);
    }

    return {
      validateTimeConfig,
      validatePlayConfig,
      stopTimedExecution,
      executeOneStep,
      executeAll,
      runManualStep,
      resetExecution,
      toggleTimedExecution,
      togglePlayExecution,
    };
  }

  global.STGraphXRuntimeController = {
    createRuntimeController,
  };
})(globalThis);
