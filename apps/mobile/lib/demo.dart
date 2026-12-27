// Dedicated Android debug entry point for tests/local-demo.cjs over USB.
import 'package:flutter/foundation.dart';
import 'main.dart' as app;
import 'services/api.dart';

void main() {
  if (!kDebugMode || apiBase != 'http://127.0.0.1:5190/api/v1') {
    throw StateError('Use ops/phone.sh with the local demo server.');
  }
  app.main();
}
