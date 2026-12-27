import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:krowd/screens/login_screen.dart';

void main() {
  testWidgets('only the local USB demo offers fictional accounts', (
    tester,
  ) async {
    await tester.pumpWidget(const MaterialApp(home: LoginScreen()));
    const demo =
        bool.fromEnvironment('KROWD_DEMO') &&
        String.fromEnvironment('KROWD_API_BASE') ==
            'http://127.0.0.1:5190/api/v1';
    expect(find.text('Door volunteer'), demo ? findsOneWidget : findsNothing);
    expect(
      find.text('SIGN IN WITH GOOGLE'),
      demo ? findsNothing : findsOneWidget,
    );
  });
}
