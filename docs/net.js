/* 三拿一 · 房间网络层（公网 MQTT over WSS） */
(function (root) {
  function createSnyNet(opt) {
    const base = 'sannayi/v1/' + opt.room;
    let client = null, connected = false, closed = false, queue = [], subs = {};
    const topic = base;
    const emit = (m) => { try { opt.onMsg && opt.onMsg(m); } catch (e) { console.error(e); } };
    const status = (s, k) => { try { opt.onStatus && opt.onStatus(s, k); } catch (e) {} };
    function sendRaw(m) {
      if (!client || !connected) return;
      try { client.publish(topic, JSON.stringify(m), { qos: 0 }); } catch (e) {}
    }
    function send(m) {
      if (connected) sendRaw(m); else queue.push(m);
    }
    function connect() {
      if (!root.mqtt) { status('error'); return; }
      try {
        client = root.mqtt.connect(opt.broker, {
          clientId: 'sny_' + (opt.pid || Math.random().toString(36).slice(2, 10)),
          clean: true, reconnectPeriod: 2500, connectTimeout: 8000, keepalive: 30
        });
      } catch (e) { status('error'); return; }
      client.on('connect', () => {
        if (closed) return;
        connected = true;
        client.subscribe(topic, { qos: 0 });
        status('on');
        queue.splice(0).forEach(m => sendRaw(m));
      });
      client.on('reconnect', () => status('connecting'));
      client.on('close', () => { connected = false; if (!closed) status('off'); });
      client.on('error', () => { if (!closed) status('error'); });
      client.on('message', (t, p) => {
        if (t !== topic) return;
        let m; try { m = JSON.parse(p.toString()); } catch (e) { return; }
        if (m && m.from) { try { opt.onSeen && opt.onSeen(m.from); } catch (e) {} }
        emit(m);
      });
    }
    function close() {
      closed = true; connected = false;
      try { client && client.end(true); } catch (e) {}
    }
    connect();
    return { send, close, topic, get connected() { return connected; } };
  }
  root.createSnyNet = createSnyNet;
})(window);
