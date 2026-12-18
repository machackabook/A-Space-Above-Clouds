function QUINE_OF_QUINES(cfg = {}) {
  const base = {
    protocol: "HTTPDFS_QUINE_V1",
    event: "STREAM_TICK",
    endpoint: "httpdfs://gaia.nexus/omnimesh",
    canvasId: "canvas-so2-root",
    nodeId: "node-alpha",
    theta: 4.79966242,
    stepDelta: 0.02098584,
    direction: 1,
    stageBytes: 4096,
    SO2: [[0.087163, 0.996194], [-0.996194, 0.087163]],
    omega39: "536659082846967296000000000000000000000",
    tumbler: "161803398874989484820458683436592351002",
    hilbert: { l2: 0.529167, entropyS: 0.16782, spinS6: 0.00002 },
    nbits: "0x1d00ffff",
    sha256d: "62786ef5ba06a923811a25bbf853d04bc37e9189e1a3368c0589535b26ca5c35",
    tickCount: 0,
    linkedNodes: [],
    attachedAngles: [0, Math.PI / 4, Math.PI / 2, Math.PI],
    flowMode: "direct",
    orderMode: "sequential"
  };

  const state = Object.assign({}, base, cfg);
  const nextTheta = Number((state.theta + state.stepDelta * state.direction).toFixed(8));
  state.theta = nextTheta;
  state.SO2 = [
    [Number(Math.cos(nextTheta).toFixed(6)), Number(Math.sin(nextTheta).toFixed(6))],
    [Number((-Math.sin(nextTheta)).toFixed(6)), Number(Math.cos(nextTheta)).toFixed(6))]
  ];
  state.tickCount += 1;

  // Twisted-pair end-to-end encoding: differential (pos, neg) pair rotated by theta
  const encodeTwistedPair = (payload, angle) => {
    const raw = typeof payload === "string" ? payload : JSON.stringify(payload);
    const bytes = Array.from(raw, (ch) => ch.charCodeAt(0));
    const phase = Math.cos(angle);
    const quad = Math.sin(angle);
    const pos = bytes.map((b, i) => Number((b + phase * ((i % 2 === 0) ? 1 : -1)).toFixed(4)));
    const neg = bytes.map((b, i) => Number((b - quad * ((i % 2 === 0) ? 1 : -1)).toFixed(4)));
    return { angle: Number(angle.toFixed(8)), pos, neg, length: bytes.length };
  };

  // Midstate transfer pipeline: consumes or directs flow to each attached fixed theta
  const orderRoutes = (angles, mode) => {
    const list = angles.slice();
    if (mode === "alternating") {
      const sorted = list.slice().sort((a, b) => a - b);
      const out = [];
      let lo = 0;
      let hi = sorted.length - 1;
      while (lo <= hi) {
        out.push(sorted[lo++]);
        if (lo <= hi) out.push(sorted[hi--]);
      }
      return out;
    }
    if (mode === "universal") {
      return list.slice().sort((a, b) => Math.cos(b - state.theta) - Math.cos(a - state.theta));
    }
    return list;
  };

  const orderedAngles = orderRoutes(state.attachedAngles, state.orderMode);
  const routeCount = orderedAngles.length;

  // Input socket verification check on each QUINE_OF_QUINES entry
  const verifyInputSocket = (inputState) => {
    const errors = [];
    if (typeof inputState.theta !== "number" || Number.isNaN(inputState.theta)) {
      errors.push("invalid_theta_type");
    }
    if (!Array.isArray(inputState.attachedAngles) || inputState.attachedAngles.length === 0) {
      errors.push("empty_attached_angles");
    }
    if (typeof inputState.nodeId !== "string" || !inputState.nodeId.trim()) {
      errors.push("missing_node_id");
    }
    return {
      ok: errors.length === 0,
      socket: "input",
      locationId: `pipeid#${inputState.tickCount}+element(${inputState.nodeId})`,
      errors
    };
  };

  // Attribute packing function for start/end sockets during serialization flow
  const packSocket = (socketRole, pipeId, elementName, payload, extraAttrs = {}) => {
    const locationId = `pipeid#${pipeId}+element(${elementName})`;
    const dataType = Array.isArray(payload) ? "array" : typeof payload;
    return Object.assign(
      {
        socket: socketRole,
        locationId,
        elementName,
        format: dataType === "object" ? "json-object" : dataType,
        serialized: JSON.stringify(payload),
        packedAtTick: state.tickCount
      },
      extraAttrs
    );
  };

  const makeRouteQuine = (idx, fixedTheta, appendedAttrs = {}) => {
    const delta = Number((fixedTheta - state.theta).toFixed(8));
    const alignment = Number(Math.cos(delta).toFixed(6));
    const prevIdx = (idx - 1 + routeCount) % routeCount;
    const nextIdx = (idx + 1) % routeCount;
    const action = state.flowMode === "consume" ? "consumed" : "directed";
    const elementName = `route_${idx}`;
    const locationId = `pipeid#${idx}+element(${elementName})`;
    const pair = encodeTwistedPair(`route:${idx}:${fixedTheta.toFixed(4)}`, fixedTheta);
    const startSocket = packSocket("start", idx, elementName, pair, appendedAttrs);
    const endSocket = packSocket("end", idx, elementName, { alignment, action }, appendedAttrs);
    const route = {
      index: idx,
      locationId,
      fixedTheta: Number(fixedTheta.toFixed(8)),
      alignment,
      action,
      bidirectional: {
        inFrom: prevIdx,
        outTo: nextIdx,
        duplex: true
      },
      sockets: {
        start: startSocket,
        end: endSocket
      },
      pair,
      routeSource: makeRouteQuine.toString(),
      updateNode(targetElementName, newAttrs = {}) {
        const merged = Object.assign({}, appendedAttrs, newAttrs, {
          updatedLocationId: `pipeid#${idx}+element(${targetElementName})`
        });
        return makeRouteQuine(idx, fixedTheta, merged);
      },
      quineRoute(direction = 1, nextFlowMode = state.flowMode) {
        const targetIdx = (idx + (direction >= 0 ? 1 : -1) + routeCount) % routeCount;
        const targetAngle = orderedAngles[targetIdx];
        const nextRoute = makeRouteQuine(targetIdx, targetAngle, appendedAttrs);
        return Object.assign(nextRoute, {
          action: nextFlowMode === "consume" ? "consumed" : "directed",
          transferredFrom: locationId,
          direction: direction >= 0 ? "forward" : "reverse"
        });
      }
    };
    return route;
  };

  const inputVerification = verifyInputSocket(state);

  const midstate = {
    tick: state.tickCount,
    theta: state.theta,
    orderMode: state.orderMode,
    inputVerification,
    pairEncoding: encodeTwistedPair(
      `${state.protocol}:${state.nodeId}:${state.tickCount}:${state.theta}`,
      state.theta
    ),
    routes: orderedAngles.map((fixedTheta, idx) => makeRouteQuine(idx, fixedTheta))
  };

  // Output socket alert trigger reporting type/format applied
  const outputAlert = {
    socket: "output",
    triggered: true,
    formatApplied: "json-object/twisted-pair",
    orderMode: state.orderMode,
    flowMode: state.flowMode,
    locationId: `pipeid#${state.tickCount}+element(${state.nodeId})`,
    message: `[OUTPUT ALERT] ${state.protocol} emitted ${routeCount} routes (${state.orderMode}/${state.flowMode}) as json-object/twisted-pair`
  };

  state.midstate = midstate;
  state.outputAlert = outputAlert;

  const quineSource = QUINE_OF_QUINES.toString();
  return Object.assign(state, {
    quineSource,
    quineSelf(overrides = {}) {
      return QUINE_OF_QUINES(Object.assign({}, state, overrides));
    },
    transferPipeline(flowMode = "direct", overrides = {}) {
      return QUINE_OF_QUINES(Object.assign({}, state, { flowMode }, overrides));
    },
    turnstile(orderMode = "sequential", flowMode = state.flowMode, overrides = {}) {
      return QUINE_OF_QUINES(Object.assign({}, state, { orderMode, flowMode }, overrides));
    }
  });
}

/**
 * End-to-end Quine spindle placing sockets in the middle (end-to-front):
 *   Top:    QuineA.py >-- socket --< QuineB.js
 *   Bottom: QuineA.js >-- socket --> QuineB.py
 * Ensures both middle AB Quines are JS-structured with sockets on either side,
 * and auto-applies repeatable arrow commands that sequentially fill ports
 * for an evenly distributed 1:1 packet flow.
 */
function quineArrowSpindle(
  payloadBytes = "QUINE_SPINDLE_SEED",
  topCfg = {},
  bottomCfg = {},
  portCount = 4
) {
  const bytes = typeof payloadBytes === "string"
    ? Array.from(payloadBytes, (ch) => ch.charCodeAt(0))
    : Array.from(payloadBytes);
  const byteCount = bytes.length;
  const hexPreview = bytes.slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");

  // Middle JS-structured QuineA.js with sockets on either side
  const middleQuineA = QUINE_OF_QUINES(Object.assign({}, topCfg, {
    nodeId: "QuineA.js",
    stageBytes: byteCount,
    linkedNodes: ["socket_left", "QuineA.js", "QuineB.js", "socket_right"]
  }));

  // Middle JS-structured QuineB.js with sockets on either side
  const middleQuineB = QUINE_OF_QUINES(Object.assign({}, bottomCfg, {
    nodeId: "QuineB.js",
    stageBytes: byteCount,
    theta: middleQuineA.theta,
    linkedNodes: ["socket_left", "QuineA.js", "QuineB.js", "socket_right"]
  }));

  // Repeatable auto-apply arrow pipeline: sequentially fills ports 1:1 per packet
  const normalizedPortCount = Math.max(1, Number(portCount) || 4);
  const makeSequentialPortPipe = (packets = [], startPort = 0) => {
    const packetList = Array.isArray(packets) ? packets : [packets];
    const portSlots = Array.from({ length: normalizedPortCount }, (_, portIdx) => ({
      port: portIdx,
      locationId: `pipeid#${portIdx}+element(port_${portIdx})`,
      packets: []
    }));

    const flowTrace = packetList.map((pkt, i) => {
      const targetPort = (startPort + i) % normalizedPortCount;
      const pktBytes = typeof pkt === "string"
        ? Array.from(pkt, (ch) => ch.charCodeAt(0))
        : Array.from(pkt);
      const entry = {
        instant: i + 1,
        port: targetPort,
        ratio: "1:1",
        arrow: `socket_left > QuineA.js > QuineB.js > socket_right [port:${targetPort}]`,
        byteCount: pktBytes.length,
        autoApplied: true,
        locationId: `pipeid#${targetPort}+element(packet_${i + 1})`
      };
      portSlots[targetPort].packets.push(entry);
      return entry;
    });

    const nextPort = (startPort + packetList.length) % normalizedPortCount;
    return {
      portCount: normalizedPortCount,
      startPort,
      nextPort,
      evenDistributionRatio: "1:1",
      ports: portSlots,
      flowTrace,
      autoApply(newPackets) {
        return makeSequentialPortPipe(newPackets, nextPort);
      },
      // Timing modulator: negated sequential increment step records, capture set to off
      modulateTiming(mode = "off", timeMs = 0, onEmit = null) {
        const scheduled = flowTrace.map((entry) => {
          return Object.assign({}, entry, {
            timing: {
              mode: "off",
              capture: "off",
              active: false
            }
          });
        });

        return {
          mode: "off",
          capture: "off",
          portCount: normalizedPortCount,
          evenDistributionRatio: "1:1",
          scheduled
        };
      }
    };
  };

  const portPipe = makeSequentialPortPipe([bytes], 0);

  const leftSocket = {
    side: "left",
    direction: "socket_left > QuineA.js",
    payloadBytes: byteCount,
    autoAccepted: true,
    locationId: `pipeid#${middleQuineA.tickCount}+element(socket_left)`,
    hexPreview
  };

  const rightSocket = {
    side: "right",
    direction: "QuineB.js > socket_right",
    payloadBytes: byteCount,
    autoAccepted: true,
    locationId: `pipeid#${middleQuineB.tickCount}+element(socket_right)`,
    hexPreview
  };

  return {
    spindle: "socket_left > QuineA.js <-> QuineB.js > socket_right",
    middleQuines: {
      A: middleQuineA,
      B: middleQuineB
    },
    sockets: {
      left: leftSocket,
      right: rightSocket
    },
    handoffReceipt: {
      byteCount,
      autoAccepted: true,
      left: leftSocket,
      right: rightSocket
    },
    portPipe,
    top: middleQuineA,
    bottom: middleQuineB,
    redirect(nextBytes = bytes) {
      const nextSpindle = quineArrowSpindle(nextBytes, middleQuineA, middleQuineB, normalizedPortCount);
      nextSpindle.redirectTrigger = {
        mode: "off",
        capture: "off",
        active: false,
        modulated: nextSpindle.portPipe.modulateTiming("off")
      };
      return nextSpindle;
    }
  };
}

/**
 * Universal same-same port-match wrapper around the Quine of Quines
 * sequential incremental timing & encoding pipeline.
 * - Matches each port individually against the last matched port on start, load, and return.
 * - Skips the next flow space and realigns rows (sprock filter-out same) if a port is directed/forwarded.
 * - Correlates green/red lock status & HSL% gradient percentile to combined dataset table params.
 * - Formats `<__> loc=console` output and handles onload seed-request-stream query fetches.
 */
function universalPortMatchWrapper(options = {}) {
  const {
    payloadBytes = "QUINE_SPINDLE_SEED",
    portCount = 4,
    phase = "load", // "start" | "load" | "return"
    directedPorts = {}, // e.g. { 1: "external-port-9" }
    datasetTable = [],
    seedQuery = null, // onload seed request stream query (fetch-only)
    topCfg = {},
    bottomCfg = {}
  } = options;

  const spindle = quineArrowSpindle(payloadBytes, topCfg, bottomCfg, portCount);
  const rawPorts = spindle.portPipe.ports;
  const alerts = [];
  let lastMatchedPort = null;

  // Evaluate each port individually for same-same match, skip-space & resize align
  const evaluatedRows = rawPorts.map((slot, idx) => {
    const directedTarget = directedPorts[slot.port];
    const isForwarded = Boolean(directedTarget);
    const matchesLast = lastMatchedPort !== null && lastMatchedPort.port === slot.port;
    const isSameSame = !isForwarded && (slot.packets.length > 0 || matchesLast);

    if (isForwarded) {
      alerts.push({
        occurred: true,
        when: phase,
        port: slot.port,
        what: "port_directed_elsewhere",
        why: `forwarded_to:${directedTarget}_skip_next_space`,
        lockStatus: "red",
        hue: "hsl(0, 78%, 48%)"
      });
    } else if (isSameSame) {
      lastMatchedPort = slot;
    }

    const rowKey = isForwarded ? `out:${slot.port}` : `in:${slot.port}`;
    return {
      index: idx,
      port: slot.port,
      locationId: slot.locationId,
      rowKey,
      phase,
      forwardedTo: directedTarget || null,
      skippedNextSpace: isForwarded,
      matchedSameSame: isSameSame,
      matchesLast,
      lockStatus: isForwarded ? "red" : "green",
      packetCount: slot.packets.length
    };
  });

  // Sprock row sort & filter out duplicate/same-forwarded entries while realigning
  const seenKeys = new Set();
  const realignedRows = evaluatedRows
    .slice()
    .sort((a, b) => Number(a.skippedNextSpace) - Number(b.skippedNextSpace) || a.port - b.port)
    .filter((row) => {
      if (seenKeys.has(row.rowKey)) return false;
      seenKeys.add(row.rowKey);
      return true;
    });

  // Compute percentile HSL% gradient correlated to combined dataset table params
  const totalRows = Math.max(1, realignedRows.length);
  const matchedTableCount = datasetTable.length > 0
    ? datasetTable.filter((entry) => entry && entry.matched).length
    : realignedRows.filter((r) => r.lockStatus === "green").length;
  const basePercentile = Math.round((matchedTableCount / Math.max(1, datasetTable.length || totalRows)) * 100);

  const filledContentTable = realignedRows.map((row, pos) => {
    const slotPercentile = Math.min(100, Math.max(0, Math.round(((pos + 1) / totalRows) * basePercentile)));
    const hueDeg = row.lockStatus === "green"
      ? 120 + Math.round((slotPercentile / 100) * 20) // green spectrum
      : Math.max(0, 12 - Math.round((slotPercentile / 100) * 12)); // red spectrum
    const hslGradient = `hsl(${hueDeg}, 76%, ${Math.max(30, Math.min(62, 36 + Math.round(slotPercentile * 0.24)))}%)`;

    return Object.assign({}, row, {
      alignedPosition: pos,
      percentile: slotPercentile,
      hslGradient,
      displayLine: `<__> loc=console color=${hslGradient} port=${row.port} status=${row.lockStatus} pct=${slotPercentile}% phase=${phase}`
    });
  });

  // Onload seed request stream (receives only query seed fetch descriptor)
  const onloadSeedRequest = seedQuery
    ? {
        loc: "onload",
        mode: "query_seed_fetch_only",
        query: String(seedQuery),
        accepted: true
      }
    : null;

  // Duplicate the evaluated table inside an inverse mirror
  const inverseMirrorTable = filledContentTable
    .slice()
    .reverse()
    .map((row, mirrorPos) => {
      const mirroredStatus = row.lockStatus === "green" ? "red" : "green";
      const mirroredPercentile = 100 - row.percentile;
      const mirroredHueDeg = mirroredStatus === "green"
        ? 120 + Math.round((mirroredPercentile / 100) * 20)
        : Math.max(0, 12 - Math.round((mirroredPercentile / 100) * 12));
      const mirroredHsl = `hsl(${mirroredHueDeg}, 76%, ${Math.max(30, Math.min(62, 36 + Math.round(mirroredPercentile * 0.24)))}%)`;
      return Object.assign({}, row, {
        mirrored: true,
        alignedPosition: mirrorPos,
        lockStatus: mirroredStatus,
        percentile: mirroredPercentile,
        hslGradient: mirroredHsl,
        displayLine: `<__> loc=console[inverse_mirror] color=${mirroredHsl} port=${row.port} status=${mirroredStatus} pct=${mirroredPercentile}% phase=${phase}`
      });
    });

  const inverseMirror = {
    mode: "inverse_mirror",
    mirroredFromPhase: phase,
    lastMatchedPort: lastMatchedPort ? lastMatchedPort.port : null,
    filledContentTable: inverseMirrorTable,
    consoleOutput: inverseMirrorTable.map((row) => row.displayLine)
  };

  return {
    phase,
    spindle,
    lastMatchedPort: lastMatchedPort ? lastMatchedPort.port : null,
    resizeAligned: alerts.length > 0,
    alerts,
    filledContentTable,
    consoleOutput: filledContentTable.map((row) => row.displayLine),
    inverseMirror,
    onloadSeedRequest,
    onReturn(nextOverrides = {}) {
      return universalPortMatchWrapper(Object.assign({}, options, nextOverrides, { phase: "return" }));
    }
  };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { QUINE_OF_QUINES, quineArrowSpindle, universalPortMatchWrapper };
}