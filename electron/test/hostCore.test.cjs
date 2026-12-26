const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const net = require("node:net")
const path = require("node:path")

const {
  HostCoreManager,
  findFreeLoopbackPort,
} = require("../dist-host-core-test/hostCore.js")
const {
  createHostBridge,
} = require("../dist-host-core-test/hostBridge.js")
const {
  createAppProtocolHandler,
} = require("../dist-host-core-test/appProtocol.js")

const workspaceRoot = path.resolve(__dirname, "..", "..")
const cacheRoot = path.join(workspaceRoot, ".cache")
fs.mkdirSync(cacheRoot, { recursive: true })

const hostCoreDir = process.env.HORNET_HOST_CORE_DIR?.trim()
  ? path.resolve(process.env.HORNET_HOST_CORE_DIR)
  : null
const hostCoreExe = process.env.HORNET_HOST_CORE_EXE?.trim()
  ? path.resolve(process.env.HORNET_HOST_CORE_EXE)
  : hostCoreDir
    ? path.join(hostCoreDir, "HornetHostCore.exe")
    : null
const hostCoreAvailable = hostCoreExe !== null && fs.existsSync(hostCoreExe)
const hostCoreSkip = hostCoreAvailable
  ? false
  : hostCoreExe
    ? `Host Core executable not found: ${hostCoreExe}`
    : "Host Core executable not configured; set HORNET_HOST_CORE_DIR or HORNET_HOST_CORE_EXE."

const makeSandbox = () => {
  const dir = fs.mkdtempSync(path.join(cacheRoot, "host-core-test-"))
  return {
    dir,
    projectsDir: path.join(dir, "projects"),
    inboxDir: path.join(dir, "inbox"),
    materialsDir: path.join(dir, "out"),
    logDir: path.join(dir, "logs"),
    cleanup() {
      fs.rmSync(dir, { recursive: true, force: true })
    },
  }
}

const createManager = (sandbox, overrides = {}) =>
  new HostCoreManager({
    executablePath: hostCoreExe,
    projectsDir: sandbox.projectsDir,
    inboxDir: sandbox.inboxDir,
    materialsDir: sandbox.materialsDir,
    logDir: sandbox.logDir,
    startupTimeoutMs: 15000,
    ...overrides,
  })

const hostFetch = (bridge, pathAndQuery, init) =>
  bridge(new Request(`hornet://app${pathAndQuery}`, init))

const makeDhf = (label) =>
  Buffer.concat([
    Buffer.from("PK\x03\x04"),
    Buffer.from(`test ${label}`),
    Buffer.from("PK\x05\x06"),
    Buffer.alloc(18),
  ])

const waitFor = async (predicate, timeoutMs = 6000) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return true
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return false
}

test("the bridge blocks non-core routes and explains an unavailable Host", async () => {
  const bridge = createHostBridge({
    getBridgeConnection: () => null,
    getStatus: () => ({
      state: "failed",
      message: "Host Core 启动失败",
      detail: "test detail",
    }),
  })

  let response = await hostFetch(bridge, "/host/open-tool?name=demucs", {
    method: "POST",
  })
  assert.equal(response.status, 404)

  response = await hostFetch(bridge, "/host/dhf/save", { method: "GET" })
  assert.equal(response.status, 405)

  response = await bridge(
    new Request("http://127.0.0.1/host/dhf/list"),
  )
  assert.equal(response.status, 404)

  response = await hostFetch(bridge, "/host/dhf/list", {
    headers: { origin: "http://127.0.0.1:9999" },
  })
  assert.equal(response.status, 503)
  const body = await response.json()
  assert.match(body.message, /Host Core 不可用/)
  assert.doesNotMatch(JSON.stringify(body), /token/i)
})

test("the packaged app protocol serves renderer files and blocks traversal", async () => {
  const parent = fs.mkdtempSync(path.join(cacheRoot, "app-protocol-test-"))
  const root = path.join(parent, "renderer")
  const assets = path.join(root, "assets")
  fs.mkdirSync(root)
  fs.mkdirSync(assets)
  fs.writeFileSync(path.join(root, "edit.html"), "<!doctype html><html></html>")
  fs.writeFileSync(path.join(assets, "main.js"), "export const value = 1")
  fs.writeFileSync(
    path.join(parent, "host-core-secret.txt"),
    "must not be served",
  )

  try {
    const handler = createAppProtocolHandler({
      rendererRoot: root,
      hostBridge: async (request) =>
        new Response(`bridge:${new URL(request.url).pathname}`),
    })

    let response = await handler(
      new Request("hornet://app/edit.html"),
    )
    assert.equal(response.status, 200)
    assert.equal(
      response.headers.get("content-type"),
      "text/html; charset=utf-8",
    )
    assert.equal(await response.text(), "<!doctype html><html></html>")

    response = await handler(new Request("hornet://app/assets/main.js"))
    assert.equal(response.status, 200)
    assert.equal(
      response.headers.get("content-type"),
      "text/javascript; charset=utf-8",
    )

    response = await handler(new Request("hornet://app/host/dhf/list"))
    assert.equal(response.status, 200)
    assert.equal(await response.text(), "bridge:/host/dhf/list")

    response = await handler(
      new Request("hornet://app/..%2Fhost-core-secret.txt"),
    )
    assert.equal(response.status, 404)
    assert.notEqual(await response.text(), "must not be served")

    response = await handler(
      new Request("hornet://app/edit.html", { method: "POST" }),
    )
    assert.equal(response.status, 405)
  } finally {
    fs.rmSync(parent, { recursive: true, force: true })
  }
})

test(
  "the Host Core starts and the bridge supports the project workflow",
  { skip: hostCoreSkip },
  async () => {
    const sandbox = makeSandbox()
    const statuses = []
    const manager = createManager(sandbox, {
      onStatus: (status) => statuses.push(status),
    })
    try {
      const status = await manager.start()
      assert.equal(status.state, "ready")
      assert.equal(status.apiVersion, "1")
      assert.ok(status.hostVersion)
      assert.ok(status.capabilities?.includes("project.save"))
      const connection = manager.getBridgeConnection()
      assert.ok(connection)
      assert.match(connection.token, /^[0-9a-f]{64}$/)
      assert.equal(JSON.stringify(status).includes(connection.token), false)
      assert.equal(
        statuses.some((entry) =>
          JSON.stringify(entry).includes(connection.token),
        ),
        false,
      )

      const bridge = createHostBridge(manager)
      const firstDhf = makeDhf("first")
      let response = await hostFetch(
        bridge,
        "/host/dhf/save?project=Demo",
        {
          method: "POST",
          body: firstDhf,
          headers: {
            "content-length": String(firstDhf.length),
            origin: "http://127.0.0.1:9999",
          },
        },
      )
      assert.equal(response.status, 200)

      const projectFile = path.join(
        sandbox.projectsDir,
        "Demo",
        "Demo.dhf",
      )
      assert.deepEqual(fs.readFileSync(projectFile), firstDhf)

      response = await hostFetch(bridge, "/host/dhf/list")
      assert.equal(response.status, 200)
      let list = await response.json()
      assert.equal(list.projects[0].name, "Demo")

      response = await hostFetch(
        bridge,
        `/host/dhf/file?path=${encodeURIComponent(projectFile)}`,
      )
      assert.equal(response.status, 200)
      assert.deepEqual(
        Buffer.from(await response.arrayBuffer()),
        firstDhf,
      )

      const secondDhf = makeDhf("autosave")
      response = await hostFetch(
        bridge,
        "/host/dhf/save?project=Demo",
        {
          method: "POST",
          body: secondDhf,
          headers: { "content-length": String(secondDhf.length) },
        },
      )
      assert.equal(response.status, 200)
      assert.deepEqual(fs.readFileSync(projectFile), secondDhf)

      response = await hostFetch(
        bridge,
        "/host/save?project=Demo&kind=audio&name=clip.wav",
        { method: "POST", body: Buffer.from("audio") },
      )
      assert.equal(response.status, 200)
      const materialFile = path.join(
        sandbox.projectsDir,
        "Demo",
        "clip.wav",
      )
      assert.equal(fs.readFileSync(materialFile, "utf8"), "audio")
      response = await hostFetch(
        bridge,
        "/host/delete?project=Demo&kind=audio&name=clip.wav",
        { method: "POST" },
      )
      assert.equal(response.status, 200)
      assert.equal(fs.existsSync(materialFile), false)

      fs.mkdirSync(sandbox.inboxDir, { recursive: true })
      fs.writeFileSync(path.join(sandbox.inboxDir, "take.wav"), "inbox")
      response = await hostFetch(bridge, "/host/inbox")
      assert.equal(response.status, 200)
      const inbox = await response.json()
      assert.ok(
        inbox.files.some((entry) => entry.name === "take.wav"),
      )
      response = await hostFetch(
        bridge,
        "/host/inbox/file?name=take.wav",
      )
      assert.equal(response.status, 200)
      assert.equal(await response.text(), "inbox")

      response = await hostFetch(
        bridge,
        "/host/project/rename?from=Demo&to=Renamed",
        { method: "POST" },
      )
      assert.equal(response.status, 200)
      assert.equal(
        fs.existsSync(path.join(sandbox.projectsDir, "Renamed", "Renamed.dhf")),
        true,
      )
      response = await hostFetch(bridge, "/host/dhf/list")
      list = await response.json()
      assert.ok(list.projects.some((entry) => entry.name === "Renamed"))

      response = await hostFetch(
        bridge,
        "/host/project/delete?name=Renamed",
        { method: "POST" },
      )
      assert.equal(response.status, 200)
      assert.equal(
        fs.existsSync(path.join(sandbox.projectsDir, "Renamed")),
        false,
      )

      response = await hostFetch(bridge, "/host/open-tool?name=demucs", {
        method: "POST",
      })
      assert.equal(response.status, 404)
    } finally {
      await manager.stop().catch(() => {})
      sandbox.cleanup()
    }
  },
)

test(
  "unexpected Host termination changes status and disables the bridge",
  { skip: hostCoreSkip },
  async () => {
    const sandbox = makeSandbox()
    const statuses = []
    const manager = createManager(sandbox, {
      onStatus: (status) => statuses.push(status),
    })
    try {
      assert.equal((await manager.start()).state, "ready")
      const bridge = createHostBridge(manager)
      let response = await hostFetch(bridge, "/host/health")
      assert.equal(response.status, 200)
      const health = await response.json()
      assert.equal(typeof health.pid, "number")

      process.kill(health.pid, "SIGKILL")
      assert.equal(
        await waitFor(() => manager.getStatus().state === "failed"),
        true,
      )
      assert.ok(
        statuses.some(
          (status) =>
            status.state === "failed" &&
            status.message === "Host Core 已意外停止",
        ),
      )
      assert.equal(manager.getBridgeConnection(), null)
      response = await hostFetch(bridge, "/host/dhf/list")
      assert.equal(response.status, 503)
    } finally {
      await manager.stop().catch(() => {})
      sandbox.cleanup()
    }
  },
)

test(
  "stopping the Host releases the lock and preserves saved projects",
  { skip: hostCoreSkip },
  async () => {
    const sandbox = makeSandbox()
    const firstManager = createManager(sandbox)
    try {
      assert.equal((await firstManager.start()).state, "ready")
      const firstConnection = firstManager.getBridgeConnection()
      assert.ok(firstConnection)
      const bridge = createHostBridge(firstManager)
      const dhf = makeDhf("persist")
      let response = await hostFetch(
        bridge,
        "/host/dhf/save?project=Persist",
        {
          method: "POST",
          body: dhf,
          headers: { "content-length": String(dhf.length) },
        },
      )
      assert.equal(response.status, 200)

      await firstManager.stop()
      assert.equal(firstManager.getStatus().state, "stopped")
      assert.equal(firstManager.getBridgeConnection(), null)

      const secondManager = createManager(sandbox)
      try {
        assert.equal((await secondManager.start()).state, "ready")
        const secondConnection = secondManager.getBridgeConnection()
        assert.ok(secondConnection)
        assert.notEqual(secondConnection.token, firstConnection.token)
        const secondBridge = createHostBridge(secondManager)
        response = await hostFetch(secondBridge, "/host/dhf/list")
        assert.equal(response.status, 200)
        const list = await response.json()
        assert.ok(
          list.projects.some((entry) => entry.name === "Persist"),
        )
        const projectFile = path.join(
          sandbox.projectsDir,
          "Persist",
          "Persist.dhf",
        )
        response = await hostFetch(
          secondBridge,
          `/host/dhf/file?path=${encodeURIComponent(projectFile)}`,
        )
        assert.deepEqual(
          Buffer.from(await response.arrayBuffer()),
          dhf,
        )
      } finally {
        await secondManager.stop().catch(() => {})
      }
    } finally {
      await firstManager.stop().catch(() => {})
      sandbox.cleanup()
    }
  },
)

test(
  "an invalid Host executable produces a clear startup failure",
  { skip: hostCoreSkip },
  async () => {
    const sandbox = makeSandbox()
    const manager = createManager(sandbox, {
      executablePath: path.join(sandbox.dir, "missing-host.exe"),
      startupTimeoutMs: 3000,
    })
    try {
      const status = await manager.start()
      assert.equal(status.state, "failed")
      assert.match(
        `${status.message} ${status.detail ?? ""}`,
        /Host Core 启动失败|无法启动 Host Core/,
      )
      const bridge = createHostBridge(manager)
      const response = await hostFetch(bridge, "/host/dhf/list")
      assert.equal(response.status, 503)
    } finally {
      await manager.stop().catch(() => {})
      sandbox.cleanup()
    }
  },
)

test(
  "an unresponsive Host times out and its lock is released",
  { skip: hostCoreSkip },
  async () => {
    const sandbox = makeSandbox()
    const timedOutManager = createManager(sandbox, {
      startupTimeoutMs: 1,
    })
    try {
      const status = await timedOutManager.start()
      assert.equal(status.state, "failed")
      assert.match(status.message, /启动超时/)

      const nextManager = createManager(sandbox)
      try {
        assert.equal((await nextManager.start()).state, "ready")
      } finally {
        await nextManager.stop().catch(() => {})
      }
    } finally {
      await timedOutManager.stop().catch(() => {})
      sandbox.cleanup()
    }
  },
)

test(
  "a port conflict is retried with another loopback port",
  { skip: hostCoreSkip },
  async () => {
    const sandbox = makeSandbox()
    const blocker = net.createServer((socket) => {
      socket.destroy()
    })
    await new Promise((resolve, reject) => {
      blocker.once("error", reject)
      blocker.listen(0, "127.0.0.1", resolve)
    })
    const occupiedPort = blocker.address().port
    let allocationCount = 0
    const manager = createManager(sandbox, {
      maxPortAttempts: 3,
      findPort: async () => {
        allocationCount += 1
        return allocationCount === 1
          ? occupiedPort
          : findFreeLoopbackPort()
      },
    })
    try {
      const status = await manager.start()
      assert.equal(status.state, "ready")
      assert.ok(allocationCount >= 2)
    } finally {
      await new Promise((resolve) => blocker.close(resolve))
      await manager.stop().catch(() => {})
      sandbox.cleanup()
    }
  },
)
