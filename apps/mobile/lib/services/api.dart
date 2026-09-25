import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import '../models/user_model.dart';

class ApiFailure implements Exception {
  final String message;
  final int? status;
  const ApiFailure(this.message, [this.status]);
  @override
  String toString() => message;
}

String get apiBase {
  const configured = String.fromEnvironment('EIGEN_API_BASE');
  final local = defaultTargetPlatform == TargetPlatform.android && !kIsWeb
      ? '10.0.2.2'
      : '127.0.0.1';
  final value = configured.isEmpty && kDebugMode
      ? 'http://$local:3100/api/v1'
      : configured.replaceFirst(RegExp(r'/+$'), '');
  final uri = Uri.tryParse(value);
  if (uri == null ||
      uri.host.isEmpty ||
      uri.userInfo.isNotEmpty ||
      uri.hasQuery ||
      uri.hasFragment ||
      !(uri.scheme == 'https' ||
          (kDebugMode &&
              uri.scheme == 'http' &&
              ['10.0.2.2', '127.0.0.1', 'localhost'].contains(uri.host)))) {
    throw const ApiFailure(
      'Configure EIGEN_API_BASE with the HTTPS API address.',
    );
  }
  return value;
}

class MobileSession {
  static const storage = FlutterSecureStorage();
  static const key = 'eigen_session_v1';
  static Future<void> save(String token, UserModel user) async {
    await storage.write(
      key: key,
      value: jsonEncode({
        'server': apiBase,
        'token': token,
        'user': user.toJson(),
        'until': DateTime.now()
            .toUtc()
            .add(const Duration(days: 7))
            .toIso8601String(),
      }),
    );
  }

  static Future<Map<String, dynamic>?> read() async {
    final raw = await storage.read(key: key);
    if (raw == null) return null;
    final data = jsonDecode(raw) as Map<String, dynamic>;
    if (data['server'] != apiBase ||
        !DateTime.parse(data['until']).isAfter(DateTime.now())) {
      return null;
    }
    return data;
  }

  static Future<void> clear() => storage.delete(key: key);
}

class EigenApi {
  const EigenApi();
  Future<Map<String, dynamic>> send(
    String path, {
    Map<String, dynamic>? body,
    String? key,
    bool login = false,
  }) async {
    final token = login
        ? null
        : (await MobileSession.read())?['token'] as String?;
    if (!login && token == null) {
      throw const ApiFailure('Session expired. Sign in again.', 401);
    }
    final url = Uri.parse('$apiBase/$path');
    final headers = {
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token',
      if (key != null) 'Idempotency-Key': key,
    };
    Future<http.Response> request() =>
        (body == null
                ? http.get(url, headers: headers)
                : http.post(url, headers: headers, body: jsonEncode(body)))
            .timeout(const Duration(seconds: 12));
    http.Response response;
    try {
      try {
        response = await request();
      } on TimeoutException {
        if (key == null) rethrow;
        response = await request();
      } on http.ClientException {
        if (key == null) rethrow;
        response = await request();
      }
    } on Exception {
      throw const ApiFailure(
        'Cannot reach Eigen. Check the connection and refresh the roster.',
      );
    }
    if (response.statusCode == 401) {
      if (!login) await MobileSession.clear();
      throw const ApiFailure('Sign in again to continue.', 401);
    }
    if (response.statusCode == 204) return {};
    final Map<String, dynamic> result;
    try {
      final json = jsonDecode(utf8.decode(response.bodyBytes));
      if (json is! Map<String, dynamic>) throw const FormatException();
      result = json;
    } on FormatException {
      throw ApiFailure(
        'Unexpected server response. Refresh and try again.',
        response.statusCode,
      );
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw ApiFailure(
        result['message'] is String ? result['message'] : 'Request rejected.',
        response.statusCode,
      );
    }
    return result;
  }
}
