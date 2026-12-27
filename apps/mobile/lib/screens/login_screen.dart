import 'package:flutter/foundation.dart';
import 'package:krowd/screens/main_screen.dart';
import 'package:flutter/material.dart';
import '../services/auth_service.dart';
import '../models/user_model.dart';
import '../services/api.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final AuthService _authService = AuthService();
  bool _isLoading = false;

  Future<void> _handleLogin([String? identity]) async {
    setState(() => _isLoading = true);

    String failure = 'Sign-in was cancelled or could not be completed.';
    try {
      final UserModel? user = identity == null
          ? await _authService.loginWithGoogle()
          : await _authService.exchange(identity);
      if (!mounted) return;
      if (user != null) {
        Navigator.pushReplacement(
          context,
          MaterialPageRoute(builder: (_) => MainScreen(user: user)),
        );
        return;
      }
    } on ApiFailure catch (error) {
      failure = error.message;
    } on Exception {
      failure = identity == null
          ? 'Google sign-in unavailable. Please try again.'
          : 'Check the USB connection and demo server.';
    }
    if (!mounted) return;
    setState(() => _isLoading = false);
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(failure)));
  }

  @override
  Widget build(BuildContext context) {
    if (kDebugMode &&
        const bool.fromEnvironment('KROWD_DEMO') &&
        apiBase == 'http://127.0.0.1:5190/api/v1') {
      return Scaffold(
        body: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(28),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'KROWD   /   LOCAL DEMO',
                    style: TextStyle(
                      color: Color(0xffc8ff60),
                      fontWeight: FontWeight.bold,
                      letterSpacing: 2,
                    ),
                  ),
                  const SizedBox(height: 18),
                  Text(
                    'Choose a test account',
                    style: Theme.of(context).textTheme.headlineMedium,
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'The phone and browser share the same sample events. Keep USB connected for live scans.',
                  ),
                  const SizedBox(height: 28),
                  if (_isLoading)
                    const LinearProgressIndicator()
                  else
                    for (final role in const {
                      'volunteer': 'Door volunteer',
                      'organizer': 'Club admin',
                      'student': 'Student',
                    }.entries)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: FilledButton(
                          onPressed: () => _handleLogin(role.key),
                          style: FilledButton.styleFrom(
                            padding: const EdgeInsets.all(18),
                          ),
                          child: Text(role.value),
                        ),
                      ),
                ],
              ),
            ),
          ),
        ),
      );
    }
    return Scaffold(
      backgroundColor: Colors.black, // Dark theme
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(32.0),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Text(
                'KROWD CHECK-IN',
                style: TextStyle(
                  color: Colors.white,
                  fontSize: 24,
                  fontWeight: FontWeight.bold,
                  letterSpacing: 2,
                ),
              ),
              const SizedBox(height: 10),
              const Text(
                'Use the Google account linked to your event duties or student pass.',
                textAlign: TextAlign.center,
                style: TextStyle(color: Colors.grey, fontSize: 16),
              ),
              const SizedBox(height: 50),

              // Show a loading spinner if they clicked the button
              _isLoading
                  ? const CircularProgressIndicator(color: Colors.white)
                  : SizedBox(
                      width: double.infinity,
                      height: 55,
                      child: ElevatedButton.icon(
                        onPressed: _handleLogin,
                        icon: const Icon(Icons.login, color: Colors.black),
                        label: const Text(
                          'SIGN IN WITH GOOGLE',
                          style: TextStyle(
                            color: Colors.black,
                            fontWeight: FontWeight.bold,
                            letterSpacing: 1,
                          ),
                        ),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: Colors.white,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                        ),
                      ),
                    ),
            ],
          ),
        ),
      ),
    );
  }
}
