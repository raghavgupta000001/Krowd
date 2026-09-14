import 'package:eigen/screens/main_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../models/user_model.dart';
import 'login_screen.dart';
import '../services/api.dart';

class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> {
  final FlutterSecureStorage _storage = const FlutterSecureStorage();

  @override
  void initState() {
    super.initState();
    _routeUser();
  }

  Future<void> _routeUser() async {
    // Discard unscoped tokens cached by versions that used the legacy server.
    try {
      await _storage.delete(key: 'jwt_token');
      await _storage.delete(key: 'cached_user');
      final data = await MobileSession.read();
      if (data == null) {
        _goToLogin();
        return;
      }
      final user = UserModel.fromJson(data['user']);
      if (!mounted) return;
      Navigator.pushReplacement(
        context,
        MaterialPageRoute(builder: (_) => MainScreen(user: user)),
      );
    } catch (_) {
      _goToLogin();
    }
  }

  void _goToLogin() {
    if (!mounted) return;
    Navigator.pushReplacement(
      context,
      MaterialPageRoute(builder: (context) => const LoginScreen()),
    );
  }

  @override
  Widget build(BuildContext context) {
    final double screenWidth = MediaQuery.of(context).size.width;
    final double startWidth = screenWidth * 0.30;
    final double targetLogoWidth = screenWidth * 0.45;

    return Scaffold(
      backgroundColor: Colors.black,
      body: Center(
        child: TweenAnimationBuilder<double>(
          tween: Tween<double>(begin: startWidth, end: targetLogoWidth),
          duration: const Duration(seconds: 2),
          curve: Curves.easeOutBack,
          builder: (BuildContext context, double size, Widget? child) {
            return Image.asset(
              'assets/images/techknow_logo.jpeg', // Or 'techknow_logo.jpeg' depending on your setup!
              width: size,
            );
          },
        ),
      ),
    );
  }
}
