// Separate entry point. The signed-in app never loads these sample attendees.
import 'package:flutter/material.dart';
import 'models/attendance_model.dart';
import 'models/event_model.dart';
import 'screens/event_details_screen.dart';
import 'services/event_service.dart';

void main() => runApp(const Preview());

class Preview extends StatelessWidget {
  const Preview({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'Krowd Preview',
    theme: ThemeData.dark(),
    debugShowCheckedModeBanner: false,
    home: const SampleDesk(),
  );
}

class SampleRoster extends EventService {
  final Map<String, String> statuses = {
    'Anika Shah': 'REGISTERED',
    'Kabir Singh': 'IN',
    'Meera Das': 'OUT',
    'Arjun Rao': 'REGISTERED',
    'Nia George': 'REGISTERED',
  };

  @override
  Future<Roster> fetchAttendees(String eventId) async => Roster([
    for (final entry in statuses.entries)
      AttendanceModel(id: entry.key, name: entry.key, status: entry.value),
  ]);

  @override
  Future<String> submitScan(
    String eventId,
    String qrCode,
    String scanType,
  ) async {
    if (!statuses.containsKey(qrCode) ||
        !(scanType == 'IN' || scanType == 'OUT') ||
        (statuses[qrCode] == 'IN') == (scanType == 'IN')) {
      throw StateError('Invalid preview movement');
    }
    statuses[qrCode] = scanType;
    return '$qrCode marked $scanType';
  }
}

class SampleDesk extends StatefulWidget {
  const SampleDesk({super.key});
  @override
  State<SampleDesk> createState() => _SampleDeskState();
}

class _SampleDeskState extends State<SampleDesk> {
  final roster = SampleRoster();
  String feedback =
      'Try an entry or exit with a sample pass. Restart to reset.';
  final event = EventModel.fromJson({
    '_id': 'sample',
    'title': 'Krowd · Code Sprint',
  });

  Future<void> simulate(BuildContext context, String type) async {
    final names = roster.statuses.keys
        .where((name) => (roster.statuses[name] == 'IN') != (type == 'IN'))
        .toList();
    final choice = await showModalBottomSheet<String>(
      context: context,
      useSafeArea: true,
      builder: (sheet) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            ListTile(
              title: Text(type == 'IN' ? 'Simulate entry' : 'Simulate exit'),
              subtitle: const Text(
                'Select a sample pass instead of scanning a QR code.',
              ),
            ),
            if (names.isEmpty)
              const ListTile(
                title: Text('No eligible passes. Try the other direction.'),
              ),
            for (final name in names)
              ListTile(
                leading: const Icon(Icons.qr_code),
                title: Text(name),
                onTap: () => Navigator.pop(sheet, name),
              ),
          ],
        ),
      ),
    );
    if (choice == null || !context.mounted) return;
    final result = await roster.submitScan(event.id, choice, type);
    if (mounted) setState(() => feedback = result);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Colors.black,
    body: SafeArea(
      child: Column(
        children: [
          Container(
            width: double.infinity,
            color: const Color(0xffc2fa68),
            padding: const EdgeInsets.all(12),
            child: Text(
              'OFFLINE PREVIEW   /   $feedback',
              style: const TextStyle(
                color: Color(0xff122219),
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          Expanded(
            child: EventDetailsScreen(
              event: event,
              service: roster,
              simulate: simulate,
            ),
          ),
        ],
      ),
    ),
  );
}
