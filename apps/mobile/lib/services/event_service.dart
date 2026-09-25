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

  Future<Roster> fetchAttendees(String eventId) async {
    final data = (await api.send('events/$eventId/attendees'))['data'];
    return Roster.fromJson(data);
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

class Roster {
  final List<Object> entries;
  final bool canExport;
  const Roster(this.entries, {this.canExport = false});
  factory Roster.fromJson(dynamic data) {
    final records = data is List ? data : data['data'] as List;
    final team = data is Map && data['type'] == 'TEAM';
    return Roster(
      records
          .map<Object>(
            (e) => team ? TeamModel.fromJson(e) : AttendanceModel.fromJson(e),
          )
          .toList(),
      canExport: data is Map && data['canExport'] == true,
    );
  }
  List<AttendanceModel> get people => [
    for (final item in entries)
      if (item is TeamModel) ...item.members else item as AttendanceModel,
  ];
  List<AttendanceModel> withStatus(String status) =>
      people.where((member) => member.status == status).toList();
}
