import 'dart:async';
import 'package:flutter/material.dart';
import '../models/event_model.dart';
import '../services/api.dart';
import '../services/edge.dart' show EdgeStore;
import 'qr_scanner_screen.dart';

class EdgeScreen extends StatefulWidget {
  final EventModel? event;
  const EdgeScreen({super.key, this.event});
  @override
  State<EdgeScreen> createState() => _EdgeScreenState();
}

class _EdgeScreenState extends State<EdgeScreen> {
  EdgeStore? store;
  final gate = TextEditingController(text: 'Gate A');
  List<Map<String, dynamic>> events = [];
  bool busy = false;
  String status = 'Opening saved rosters…';
  Timer? timer;
  late final AppLifecycleListener lifecycle;

  @override
  void initState() {
    super.initState();
    lifecycle = AppLifecycleListener(onResume: sync);
    timer = Timer.periodic(const Duration(seconds: 30), (_) {
      if (WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed &&
          events.any((e) => e['pending'] > 0)) {
        sync();
      }
    });
    run((s) async => 'Saved rosters are available offline.');
  }

  @override
  void dispose() {
    timer?.cancel();
    lifecycle.dispose();
    gate.dispose();
    super.dispose();
  }

  Future<void> run(Future<String> Function(EdgeStore) action) async {
    if (busy || !mounted) return;
    setState(() => busy = true);
    try {
      final s = store ??= await EdgeStore.open();
      status = await action(s);
    } on ApiFailure catch (e) {
      status = e.message;
    } catch (_) {
      status = 'Unable to open or update this device’s roster.';
    } finally {
      try {
        events = await store?.events() ?? [];
      } catch (_) {
        status = 'Device storage unavailable.';
      }
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> sync() => run((s) async {
    await s.sync();
    return 'Sync finished. Check any conflicts below.';
  });

  Future<void> scan(String id, String direction) async {
    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => QRScannerScreen(
          scanType: direction,
          offline: (code) => store!.scan(id, code, direction),
        ),
      ),
    );
    if (mounted) await sync();
  }

  Future<void> review(String id) async {
    final items = await store!.conflicts(id);
    if (!mounted) return;
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Review with the organizer'),
        content: SingleChildScrollView(
          child: Text(
            items.map((r) => "${r['label']}\n${r['result']}").join('\n\n'),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final event = widget.event;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Krowd Edge'),
        actions: [
          IconButton(
            tooltip: 'Sync saved scans',
            onPressed: busy ? null : sync,
            icon: const Icon(Icons.sync),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          Text(
            'Offline entry',
            style: Theme.of(context).textTheme.headlineMedium,
          ),
          const SizedBox(height: 12),
          const Text(
            'Download a roster at each gate before going offline. Use signed event passes only. Entry is provisional until synced. Two disconnected gates may accept the same pass.',
          ),
          if (event != null) ...[
            const SizedBox(height: 16),
            Text(event.title),
            TextField(
              controller: gate,
              maxLength: 24,
              decoration: const InputDecoration(labelText: 'Gate name'),
            ),
            FilledButton(
              onPressed: busy
                  ? null
                  : () => run((s) async {
                      await s.prepare(event.id, gate.text);
                      return 'Roster saved for up to 12 hours or until the event ends.';
                    }),
              child: const Text('Download or refresh roster'),
            ),
          ],
          const SizedBox(height: 18),
          if (busy) const LinearProgressIndicator(),
          Text(status, style: const TextStyle(color: Colors.amber)),
          for (final e in events.where(
            (e) => event == null || e['id'] == event.id,
          ))
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      e['title'],
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                    Text(
                      "${e['gate']} · ${e['pending']} pending · ${e['conflicts']} conflicts",
                    ),
                    if (e['conflicts'] > 0)
                      TextButton(
                        onPressed: () => review(e['id']),
                        child: const Text('Review conflicts'),
                      ),
                    Wrap(
                      spacing: 10,
                      children: [
                        for (final d in ['IN', 'OUT'])
                          OutlinedButton(
                            onPressed: busy ? null : () => scan(e['id'], d),
                            child: Text('Scan $d'),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          if (events.isEmpty && event == null)
            const Text(
              'Open an assigned event and tap the offline icon to prepare a roster.',
            ),
          const SizedBox(height: 12),
          const Text(
            'Keep Edge open to retry pending scans every 30 seconds. You can reopen it from the duty roster after a restart.',
          ),
        ],
      ),
    );
  }
}
