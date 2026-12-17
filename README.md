# CleanCity AI – Smart Sweeper Management and Waste Monitoring System
## Developed By : HARISELVAN S

## Title of the Project

**CleanCity AI: An AI-Powered Smart Sweeper Management and Waste Monitoring System**

CleanCity AI is a smart municipal waste management platform that integrates digital sanitation management, garbage monitoring, intelligent task allocation and cleaning verification to improve urban cleanliness, operational efficiency and accountability.

## About

CleanCity AI is designed to modernize traditional municipal waste management by providing a centralized web-based platform for monitoring garbage and managing sanitation workers.

Traditional waste management systems often depend on manual garbage inspections, communication and record maintenance. These processes can lead to delayed garbage identification, inefficient sweeper allocation and difficulties in verifying cleaning activities.

To overcome these challenges, CleanCity AI provides a centralized platform where administrators can manage sweepers, supervisors, cleaning areas, attendance and sanitation tasks.

The system also supports garbage reporting and image-based cleaning evidence management. Its planned AI enhancements include camera-based garbage detection, GPS-supported location identification and historical-data-based garbage hotspot prediction.

The primary objective is to improve municipal sanitation operations through intelligent monitoring, efficient task management and transparent cleaning verification.

## Features

- **Centralized Dashboard:** Provides a unified interface to monitor municipal sanitation activities.
- **Firebase Authentication:** Secure user authentication using Firebase.
- **Role-Based Access Control:** Supports Admin, Supervisor and Sweeper roles.
- **Sweeper Management:** Maintains and manages sanitation worker information.
- **Supervisor Management:** Supports supervisor registration and assignment.
- **Area Management:** Organizes cleaning locations and municipal zones.
- **Task Management:** Creates, assigns and monitors cleaning tasks.
- **Intelligent Sweeper Assignment:** Selects suitable sweepers based on availability, assigned area and workload.
- **Attendance Management:** Maintains sanitation worker attendance records.
- **Garbage Reporting:** Supports recording garbage-related reports and locations.
- **Evidence Management:** Stores before-and-after cleaning images for verification.
- **Notification Management:** Supports communication and updates within the platform.
- **AI-Based Garbage Detection:** Camera-based garbage detection as an intelligent monitoring capability.
- **GPS-Based Location Identification:** Supports location-aware garbage reporting where device location is available.
- **Garbage Hotspot Prediction:** Planned machine learning enhancement for identifying high-risk garbage accumulation areas using historical data.
- **Scalable Architecture:** Uses React, Node.js and Firebase services to support modular development.

## Requirements

### Hardware Requirements

- Processor: Intel Core i3 or above.
- RAM: Minimum 4 GB (8 GB recommended).
- Storage: Minimum 2 GB free space for development tools and project files.
- Internet Connection: Required for Firebase services and application access.
- Camera: Mobile device camera or compatible camera for garbage monitoring features.
- GPS: GPS-enabled device for location-based reporting.

### Software Requirements

- Operating System: Windows 10/11 or Ubuntu 64-bit.
- Frontend Development: React.js and Vite.
- UI Framework: Bootstrap.
- Backend Development: Node.js and Express.js.
- Authentication: Firebase Authentication.
- Database: Cloud Firestore.
- Image Storage: Firebase Storage.
- Programming Languages: JavaScript, HTML and CSS.
- IDE: Visual Studio Code.
- Version Control: Git and GitHub.
- Browser: Google Chrome or any modern web browser.

### Additional AI Development Requirements

For the proposed machine learning and computer vision enhancements:

- Python for machine learning development.
- OpenCV for image processing.
- YOLO-based object detection for garbage identification.
- NumPy and Pandas for dataset processing.
- Scikit-learn for machine learning model development and evaluation.
- FastAPI for integrating a separately deployed Python prediction service, if required.

## System Architecture

CleanCity AI follows a modular client-server architecture integrated with Firebase services.

### Architecture Overview
<img width="1536" height="1024" alt="CleanCity AI System Architecture (1)" src="https://github.com/user-attachments/assets/aa00edfe-843e-4997-bf8c-16d2438b42d7" />


### Architecture Components

1. **Frontend Layer:** React and Vite provide the user interface, while Bootstrap supports responsive design.
2. **Backend Layer:** Node.js and Express handle application APIs and business logic.
3. **Authentication Layer:** Firebase Authentication manages user authentication.
4. **Database Layer:** Cloud Firestore stores application records, including user, area and task information.
5. **Storage Layer:** Firebase Storage manages image evidence.
6. **AI Layer:** Camera-based garbage detection and historical-data-based prediction are intended to enhance future monitoring capabilities.

## Output

The following screenshots can be added to demonstrate the implemented application.

### Output 1 – Login Page

The login page allows registered users to securely access the CleanCity AI platform.

<img width="1884" height="961" alt="image" src="https://github.com/user-attachments/assets/5b9b6c0f-051e-4681-ad4a-12bba2830422" />


### Output 2 – Admin Dashboard

The dashboard provides centralized access to the main municipal management modules.

<img width="1876" height="979" alt="image" src="https://github.com/user-attachments/assets/646e977d-00c7-442e-a83e-651991f9d196" />


### Output 3 – Sweeper Management

Displays sanitation worker information and supports worker management.

<img width="1886" height="1024" alt="image" src="https://github.com/user-attachments/assets/39688b5f-a9eb-4cbf-ac54-9697019aa71e" />


### Output 4 – Task Management

Allows administrators to create cleaning tasks and assign them to suitable sweepers.

<img width="1878" height="970" alt="image" src="https://github.com/user-attachments/assets/d0c37e7f-2537-4f1f-9f3b-9ff6e2301fd6" />



### Output 5 – Garbage Monitoring

Displays garbage reports and associated monitoring information.

<img width="1899" height="903" alt="image" src="https://github.com/user-attachments/assets/9e508783-2c3c-4e0b-8092-63305c5706c5" />


### Output 6 – Cleaning Evidence

Supports the management of cleaning evidence images for before-and-after verification.

<img width="1885" height="903" alt="image" src="https://github.com/user-attachments/assets/1c325e54-4d59-4218-847e-1e96e4a4d202" />


## Results and Impact

CleanCity AI provides a centralized digital platform for managing municipal sanitation operations.

The implemented modules support user authentication, sweeper and supervisor management, area management, task assignment, attendance and evidence records.

The platform aims to reduce manual coordination, improve task allocation and provide better visibility into sanitation activities.

Its evidence management functionality supports more transparent cleaning verification by maintaining associated image records.

The proposed AI and machine learning enhancements provide a foundation for future garbage detection, historical waste analysis and hotspot prediction.

**Evaluation Status:** Real-world garbage prediction accuracy and machine learning performance metrics require further dataset collection, model training and validation. No unverified accuracy, precision or recall values are claimed.

## Future Enhancements

- Improve real-time garbage detection using camera-based computer vision.
- Integrate mobile CCTV monitoring for continuous garbage observation.
- Automatically capture garbage evidence when a detection is confirmed.
- Integrate GPS coordinates with garbage reports.
- Develop a validated machine learning model for garbage quantity forecasting.
- Predict high-risk garbage accumulation areas for the next seven days.
- Display predicted garbage hotspots using Google Maps.
- Improve intelligent sweeper allocation based on location and workload.
- Develop a dedicated mobile application for supervisors and sweepers.
- Generate municipal sanitation performance reports and analytics.

## Articles Published / References

### Technical References

1. React Documentation – https://react.dev/
2. Vite Documentation – https://vite.dev/guide/
3. Node.js Documentation – https://nodejs.org/docs/
4. Express.js Documentation – https://expressjs.com/
5. Firebase Documentation – https://firebase.google.com/docs
6. Cloud Firestore Documentation – https://firebase.google.com/docs/firestore
7. Bootstrap Documentation – https://getbootstrap.com/docs/
8. Ultralytics YOLO Documentation – https://docs.ultralytics.com/
9. Scikit-learn Documentation – https://scikit-learn.org/stable/



## License

This project is developed for academic and educational purposes. Add an appropriate open-source license if you intend to distribute the source code publicly.
