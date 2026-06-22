const vscode = require('vscode');
const { getBootstrapGraph, BootstrapStage } = require('./bootstrap_graph');
const { getPrefetchManager } = require('./prefetch');
const { getPortManifest } = require('./port_manifest');
const { getDeferredInit } = require('./deferred_init');
const { buildPortContext } = require('./context');
const { getCommandGraph } = require('./command_graph');

class WorkspaceSetup {
  constructor() {
    this.context = null;
    this.manifest = null;
    this.prefetch = null;
    this.deferredInit = null;
    this.commandGraph = null;
  }

  async run(workspaceRoot) {
    const graph = getBootstrapGraph();

    const prefetchMgr = getPrefetchManager();
    this.prefetch = await prefetchMgr.runAll(workspaceRoot);

    graph.advance(BootstrapStage.Setup);
    this.context = buildPortContext();

    graph.advance(BootstrapStage.Manifest);
    this.manifest = getPortManifest();

    graph.advance(BootstrapStage.ModeRoute);
    this.commandGraph = getCommandGraph();
    this.deferredInit = getDeferredInit();

    return this;
  }

  get summary() {
    const m = this.manifest;
    return {
      context: this.context ? { files: this.context.files?.length || 0 } : null,
      manifest: m ? m.summary : null,
      deferred: this.deferredInit ? this.deferredInit.summary : null,
    };
  }
}

async function runSetup(workspaceRoot) {
  const setup = new WorkspaceSetup();
  return setup.run(workspaceRoot);
}

module.exports = {
  WorkspaceSetup,
  runSetup,
};
