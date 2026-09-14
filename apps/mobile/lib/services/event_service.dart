import 'package:uuid/uuid.dart';
import '../models/event_model.dart';
import '../models/attendance_model.dart';
import '../models/team_model.dart';
import 'api.dart';

class EventService {
  const EventService({this.api = const EigenApi()});
  final EigenApi api;
  Future<List<EventModel>> fetchMyEvents() async {
    final data = (await api.send('events/my-club-events'))['data'] as List;
    return data.map((e) => EventModel.fromJson(e)).toList();
  }

  Future<List<dynamic>> fetchAttendees(String eventId) async {
    final data = (await api.send('events/$eventId/attendees'))['data'];
    final records = data is List ? data : data['data'] as List;
    if (data is Map && data['type'] == 'TEAM') {
      return records.map((e) => TeamModel.fromJson(e)).toList();
    }
    return records.map((e) => AttendanceModel.fromJson(e)).toList();
  }

  Future<String> submitScan(
    String eventId,
    String qrCode,
    String scanType,
  ) async {
    final response = await api.send(
      'events/$eventId/scan',
      body: {'qrCodeIdentifier': qrCode.trim(), 'scanType': scanType},
      key: const Uuid().v4(),
    );
    return response['message'] as String;
  }
}
